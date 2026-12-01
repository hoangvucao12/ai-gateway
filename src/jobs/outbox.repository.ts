import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";

export type OutboxScopeType = "tenant" | "system";
export type OutboxStatus =
  "pending" | "leased" | "done" | "quarantined" | "expired";

export interface EnqueueOutboxInput {
  scopeType: OutboxScopeType;
  tenantId: string | null;
  jobType: string;
  payloadVersion: number;
  targetType: string;
  targetId: string;
  expectedVersion: number;
  dedupKey: string;
  payload: Record<string, string | number | boolean>;
  availableAt?: Date;
  deadlineAt: Date;
  maxAttempts?: number;
}

export interface OutboxJobRecord {
  id: string;
  scopeType: OutboxScopeType;
  tenantId: string | null;
  jobType: string;
  payloadVersion: number;
  targetType: string;
  targetId: string;
  expectedVersion: number;
  dedupKey: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  availableAt: Date;
  deadlineAt: Date;
  attempts: number;
  maxAttempts: number;
  leaseOwner: string | null;
  leaseGeneration: number;
  leaseExpiresAt: Date | null;
  lastErrorCode: string | null;
  reclaimedFromExpired?: boolean;
}

export interface OutboxMetrics {
  depth: number;
  oldestAgeMs: number;
  retriesTotal: number;
  expiredLeasesTotal: number;
  quarantinedTotal: number;
  completedTotal: number;
}

const ALLOWED_PAYLOAD_KEYS = new Set([
  "tenantId",
  "targetId",
  "operationId",
  "challengeId",
  "slotId",
  "scopeType",
  "objectType",
  "version",
  "epoch",
]);

function validateAllowlistPayload(
  scopeType: OutboxScopeType,
  tenantId: string | null,
  payload: Record<string, string | number | boolean>,
): void {
  if (scopeType === "tenant" && !tenantId) {
    throw new Error("Tenant-scoped job requires tenantId");
  }
  if (scopeType === "system" && tenantId !== null) {
    throw new Error("System-scoped job must not bind a tenantId");
  }
  for (const [k, v] of Object.entries(payload)) {
    if (!ALLOWED_PAYLOAD_KEYS.has(k)) {
      throw new Error(`Disallowed outbox payload key: ${k}`);
    }
    if (
      typeof v !== "string" &&
      typeof v !== "number" &&
      typeof v !== "boolean"
    ) {
      throw new Error(`Outbox payload key ${k} must be primitive`);
    }
  }
  if (
    scopeType === "tenant" &&
    payload.tenantId !== undefined &&
    payload.tenantId !== tenantId
  ) {
    throw new Error("Outbox payload tenantId mismatch");
  }
}

interface RawOutboxRow {
  id: string;
  scope_type: string;
  tenant_id: string | null;
  job_type: string;
  payload_version: number;
  target_type: string;
  target_id: string;
  expected_version: number;
  dedup_key: string;
  payload: unknown;
  status: string;
  available_at: Date;
  deadline_at: Date;
  attempts: number;
  max_attempts: number;
  lease_owner: string | null;
  lease_generation: number;
  lease_expires_at: Date | null;
  last_error_code: string | null;
  prev_status?: string;
}

function mapRow(row: RawOutboxRow): OutboxJobRecord {
  return {
    id: row.id,
    scopeType: row.scope_type as OutboxScopeType,
    tenantId: row.tenant_id,
    jobType: row.job_type,
    payloadVersion: row.payload_version,
    targetType: row.target_type,
    targetId: row.target_id,
    expectedVersion: row.expected_version,
    dedupKey: row.dedup_key,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    status: row.status as OutboxStatus,
    availableAt: row.available_at,
    deadlineAt: row.deadline_at,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    leaseOwner: row.lease_owner,
    leaseGeneration: row.lease_generation,
    leaseExpiresAt: row.lease_expires_at,
    lastErrorCode: row.last_error_code,
    reclaimedFromExpired:
      row.prev_status !== undefined ? row.prev_status === "leased" : undefined,
  };
}

@Injectable()
export class OutboxRepository {
  private testNow: (() => Date) | null = null;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  setClockForTest(fn: (() => Date) | null): void {
    this.testNow = fn;
  }

  private getNow(): Date {
    return this.testNow ? this.testNow() : new Date();
  }

  async enqueueTx(
    tx: Prisma.TransactionClient,
    input: EnqueueOutboxInput,
  ): Promise<{ created: boolean; job: OutboxJobRecord }> {
    validateAllowlistPayload(input.scopeType, input.tenantId, input.payload);
    const id = randomUUID();
    const now = this.getNow();
    const availableAt = input.availableAt ?? now;
    const maxAttempts = input.maxAttempts ?? 3;
    const payloadJson = JSON.stringify(input.payload);

    const inserted = await tx.$queryRaw<RawOutboxRow[]>`
      INSERT INTO outbox_jobs (
        id, scope_type, tenant_id, job_type, payload_version,
        target_type, target_id, expected_version, dedup_key, payload,
        status, available_at, deadline_at, attempts, max_attempts,
        lease_generation, created_at, updated_at
      ) VALUES (
        ${id}, ${input.scopeType}, ${input.tenantId}, ${input.jobType}, ${input.payloadVersion},
        ${input.targetType}, ${input.targetId}, ${input.expectedVersion}, ${input.dedupKey}, ${payloadJson}::jsonb,
        'pending', ${availableAt}, ${input.deadlineAt}, 0, ${maxAttempts},
        0, ${now}, ${now}
      )
      ON CONFLICT (dedup_key) DO NOTHING
      RETURNING *
    `;

    if (inserted.length > 0) {
      return { created: true, job: mapRow(inserted[0]) };
    }

    const existing = await tx.$queryRaw<RawOutboxRow[]>`
      SELECT * FROM outbox_jobs WHERE dedup_key = ${input.dedupKey} LIMIT 1
    `;
    if (existing.length === 0) {
      throw new Error("Outbox dedup lookup failed");
    }
    return { created: false, job: mapRow(existing[0]) };
  }

  async claimDue(opts: {
    workerId: string;
    leaseMs: number;
    limit?: number;
  }): Promise<OutboxJobRecord[]> {
    const limit = opts.limit ?? 10;
    const leaseSec = opts.leaseMs / 1000;
    const testNow = this.testNow ? this.testNow() : null;

    return this.prisma.$transaction(async (tx) => {
      const rows = testNow
        ? await tx.$queryRaw<RawOutboxRow[]>`
            WITH candidate AS (
              SELECT id, status AS prev_status
              FROM outbox_jobs
              WHERE (
                (status = 'pending' AND available_at <= ${testNow})
                OR (status = 'leased' AND lease_expires_at <= ${testNow})
              )
              ORDER BY available_at ASC, created_at ASC
              LIMIT ${limit}
              FOR UPDATE SKIP LOCKED
            )
            UPDATE outbox_jobs j
            SET status = 'leased',
                lease_owner = ${opts.workerId},
                lease_generation = j.lease_generation + 1,
                lease_expires_at = ${new Date(testNow.getTime() + opts.leaseMs)},
                attempts = j.attempts + 1,
                updated_at = ${testNow}
            FROM candidate c
            WHERE j.id = c.id
            RETURNING j.*, c.prev_status
          `
        : await tx.$queryRaw<RawOutboxRow[]>`
            WITH candidate AS (
              SELECT id, status AS prev_status
              FROM outbox_jobs
              WHERE (
                (status = 'pending' AND available_at <= NOW())
                OR (status = 'leased' AND lease_expires_at <= NOW())
              )
              ORDER BY available_at ASC, created_at ASC
              LIMIT ${limit}
              FOR UPDATE SKIP LOCKED
            )
            UPDATE outbox_jobs j
            SET status = 'leased',
                lease_owner = ${opts.workerId},
                lease_generation = j.lease_generation + 1,
                lease_expires_at = NOW() + (${leaseSec} * interval '1 second'),
                attempts = j.attempts + 1,
                updated_at = NOW()
            FROM candidate c
            WHERE j.id = c.id
            RETURNING j.*, c.prev_status
          `;
      return rows.map(mapRow);
    });
  }

  async hasLeaseTx(
    tx: Prisma.TransactionClient,
    params: {
      jobId: string;
      leaseOwner: string;
      leaseGeneration: number;
      tenantId: string | null;
      expectedVersion: number;
    },
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM outbox_jobs WHERE id = ${params.jobId}
        AND status = 'leased' AND lease_owner = ${params.leaseOwner}
        AND lease_generation = ${params.leaseGeneration}
        AND expected_version = ${params.expectedVersion}
        AND tenant_id IS NOT DISTINCT FROM ${params.tenantId}
        AND lease_expires_at > COALESCE(${this.testNow?.() ?? null}::timestamp, NOW())
      FOR UPDATE
    `;
    return rows.length === 1;
  }

  async completeWithCasTx(
    tx: Prisma.TransactionClient,
    params: {
      jobId: string;
      leaseOwner: string;
      leaseGeneration: number;
      tenantId: string | null;
      expectedVersion: number;
    },
  ): Promise<boolean> {
    const affected = await tx.$executeRaw`
      UPDATE outbox_jobs
      SET status = 'done',
          completed_at = NOW(),
          lease_owner = NULL,
          lease_expires_at = NULL,
          last_error_code = NULL,
          updated_at = NOW()
      WHERE id = ${params.jobId}
        AND status = 'leased'
        AND lease_owner = ${params.leaseOwner}
        AND lease_generation = ${params.leaseGeneration}
        AND expected_version = ${params.expectedVersion}
        AND tenant_id IS NOT DISTINCT FROM ${params.tenantId}
        AND lease_expires_at > COALESCE(${this.testNow?.() ?? null}::timestamp, NOW())
    `;
    return Number(affected) === 1;
  }

  async releaseForRetry(params: {
    jobId: string;
    leaseOwner: string;
    leaseGeneration: number;
    errorCode: string;
    backoffMs: number;
  }): Promise<boolean> {
    const backoffSec = params.backoffMs / 1000;
    const affected = await this.prisma.$executeRaw`
      UPDATE outbox_jobs
      SET status = CASE
            WHEN NOW() + (${backoffSec} * interval '1 second') > deadline_at OR attempts >= max_attempts THEN 'quarantined'
            ELSE 'pending'
          END,
          available_at = CASE
            WHEN NOW() + (${backoffSec} * interval '1 second') > deadline_at OR attempts >= max_attempts THEN available_at
            ELSE NOW() + (${backoffSec} * interval '1 second')
          END,
          lease_owner = NULL,
          lease_expires_at = NULL,
          last_error_code = ${params.errorCode},
          updated_at = NOW()
      WHERE id = ${params.jobId}
        AND status = 'leased'
        AND lease_owner = ${params.leaseOwner}
        AND lease_generation = ${params.leaseGeneration}
    `;
    return Number(affected) === 1;
  }

  async quarantineWithCas(params: {
    jobId: string;
    leaseOwner: string;
    leaseGeneration: number;
    errorCode: string;
  }): Promise<boolean> {
    const affected = await this.prisma.$executeRaw`
      UPDATE outbox_jobs
      SET status = 'quarantined',
          lease_owner = NULL,
          lease_expires_at = NULL,
          last_error_code = ${params.errorCode},
          updated_at = NOW()
      WHERE id = ${params.jobId}
        AND status = 'leased'
        AND lease_owner = ${params.leaseOwner}
        AND lease_generation = ${params.leaseGeneration}
    `;
    return Number(affected) === 1;
  }

  async countAll(): Promise<number> {
    return this.prisma.outboxJob.count();
  }

  async getMetrics(): Promise<OutboxMetrics> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        depth: bigint;
        oldest_age_ms: number | null;
        retries_total: bigint;
        expired_leases_total: bigint;
        quarantined_total: bigint;
        completed_total: bigint;
      }>
    >`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('pending', 'leased')) AS depth,
        COALESCE(
          EXTRACT(EPOCH FROM (NOW() - MIN(available_at) FILTER (WHERE status IN ('pending', 'leased')))) * 1000,
          0
        )::float8 AS oldest_age_ms,
        COALESCE(SUM(GREATEST(attempts - 1, 0)), 0) AS retries_total,
        COALESCE(SUM(GREATEST(lease_generation - 1, 0)), 0) AS expired_leases_total,
        COUNT(*) FILTER (WHERE status = 'quarantined') AS quarantined_total,
        COUNT(*) FILTER (WHERE status = 'done') AS completed_total
      FROM outbox_jobs
    `;
    const r = rows[0];
    return {
      depth: Number(r.depth),
      oldestAgeMs: Math.max(0, Math.round(r.oldest_age_ms ?? 0)),
      retriesTotal: Number(r.retries_total),
      expiredLeasesTotal: Number(r.expired_leases_total),
      quarantinedTotal: Number(r.quarantined_total),
      completedTotal: Number(r.completed_total),
    };
  }
}
