import { Inject, Injectable } from "@nestjs/common";
import crypto from "node:crypto";
import { OutboxRepository } from "../jobs/outbox.repository";
import { PrismaService } from "../prisma/prisma.service";
import {
  JournalMarkerKind,
  JournalStore,
  JournalUnavailableError,
  OperationConflictError,
} from "./journal.store";

export type CrashBarrier = "none" | "after_intent" | "after_object" | "after_head";

export class JournalPendingError extends Error {
  constructor(
    public readonly operationId: string,
    public readonly reason: string,
  ) {
    super(`Journal pending for ${operationId}: ${reason}`);
  }
}

export function hashIntentPayload(payload: Record<string, unknown>): string {
  const keys = Object.keys(payload).sort();
  const canonical: Record<string, unknown> = {};
  for (const k of keys) {
    canonical[k] = payload[k];
  }
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex");
}

@Injectable()
export class RestrictionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(JournalStore) private readonly journal: JournalStore,
  ) {}

  async applyPolicyFloor(input: {
    operationId: string;
    tenantId: string;
    objectType: "key" | "alias";
    objectId: string;
    crashBarrier?: CrashBarrier;
  }): Promise<{ minVersion: number; headSeq: number; reused: boolean }> {
    const payloadHash = hashIntentPayload({
      kind: "policy_floor",
      tenantId: input.tenantId,
      objectType: input.objectType,
      objectId: input.objectId,
    });
    const barrier = input.crashBarrier ?? "none";

    // Step 1: Lock scope, check/create intent and enqueue reconcile outbox in ONE transaction
    const prepared = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.restrictionIntent.findUnique({
        where: { operationId: input.operationId },
      });
      if (existing) {
        if (existing.payloadHash !== payloadHash) {
          throw new OperationConflictError(input.operationId);
        }
        return {
          minVersion: existing.minVersion,
          alreadyCompleted: existing.status === "completed",
          journalSeq: existing.journalSeq,
        };
      }

      const scopes = await tx.$queryRaw<
        Array<{ id: string; policy_version: number; min_policy_version: number }>
      >`
        SELECT id, policy_version, min_policy_version
        FROM policy_scopes
        WHERE tenant_id = ${input.tenantId}
          AND object_type = ${input.objectType}
          AND object_id = ${input.objectId}
        FOR UPDATE
      `;

      const scope = scopes[0];
      if (!scope) {
        throw new Error("PolicyScope not found");
      }

      const targetVersion =
        Math.max(scope.policy_version, scope.min_policy_version) + 1;

      await tx.restrictionIntent.create({
        data: {
          operationId: input.operationId,
          tenantId: input.tenantId,
          kind: "policy_floor",
          objectType: input.objectType,
          objectId: input.objectId,
          payloadHash,
          minVersion: targetVersion,
          status: "pending",
        },
      });

      await this.outbox.enqueueTx(tx, {
        scopeType: "tenant",
        tenantId: input.tenantId,
        jobType: "restriction.reconcile.v1",
        payloadVersion: 1,
        targetType: input.objectType,
        targetId: input.objectId,
        expectedVersion: targetVersion,
        dedupKey: `restriction:${input.operationId}`,
        payload: {
          tenantId: input.tenantId,
          targetId: input.objectId,
          operationId: input.operationId,
          objectType: input.objectType,
          version: targetVersion,
        },
        deadlineAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        maxAttempts: 5,
      });

      return {
        minVersion: targetVersion,
        alreadyCompleted: false,
        journalSeq: null as number | null,
      };
    });

    if (barrier === "after_intent") {
      throw new Error("CRASH_BARRIER:after_intent");
    }

    // Step 2: Publish marker to off-host journal outside DB transaction
    let published: ReturnType<JournalStore["publishMarkerWithRetry"]>;
    try {
      published = this.journal.publishMarkerWithRetry(
        {
          operationId: input.operationId,
          payloadHash,
          tenantId: input.tenantId,
          kind: "policy_floor",
          objectType: input.objectType,
          objectId: input.objectId,
          minVersion: prepared.minVersion,
        },
        {
          crashBarrier:
            barrier === "after_object" || barrier === "after_head"
              ? barrier
              : "none",
        },
      );
    } catch (err: unknown) {
      if (err instanceof JournalUnavailableError) {
        throw new JournalPendingError(input.operationId, err.reason);
      }
      throw err;
    }

    // Step 3: Finalize DB intent, scope floor and outbox dedup job
    await this.finalizeMarkerInDb({
      operationId: input.operationId,
      kind: "policy_floor",
      tenantId: input.tenantId,
      objectType: input.objectType,
      objectId: input.objectId,
      minVersion: prepared.minVersion,
      journalSeq: published.record.seq,
      journalHash: published.record.hash,
    });

    return {
      minVersion: prepared.minVersion,
      headSeq: published.head.seq,
      reused: published.reused || prepared.alreadyCompleted,
    };
  }

  async finalizeMarkerInDb(params: {
    operationId: string;
    kind: JournalMarkerKind;
    tenantId: string | null;
    objectType: string;
    objectId: string;
    minVersion: number;
    journalSeq: number;
    journalHash: string;
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.restrictionIntent.updateMany({
        where: { operationId: params.operationId },
        data: {
          status: "completed",
          journalSeq: params.journalSeq,
          journalHash: params.journalHash,
        },
      });

      if (params.kind === "policy_floor" && params.tenantId) {
        await tx.$executeRaw`
          UPDATE policy_scopes
          SET policy_version = GREATEST(policy_version, ${params.minVersion}),
              min_policy_version = GREATEST(min_policy_version, ${params.minVersion}),
              updated_at = NOW()
          WHERE tenant_id = ${params.tenantId}
            AND object_type = ${params.objectType}
            AND object_id = ${params.objectId}
        `;
      } else if (params.kind === "session_revoke" && params.tenantId) {
        await tx.$executeRaw`
          UPDATE tenants
          SET session_epoch = GREATEST(session_epoch, ${params.minVersion}),
              updated_at = NOW()
          WHERE id = ${params.tenantId}
        `;
      }

      await tx.$executeRaw`
        UPDATE outbox_jobs
        SET status = 'done',
            completed_at = NOW(),
            lease_owner = NULL,
            lease_expires_at = NULL,
            updated_at = NOW()
        WHERE dedup_key = ${`restriction:${params.operationId}`}
          AND status IN ('pending', 'leased')
      `;
    });
  }
}
