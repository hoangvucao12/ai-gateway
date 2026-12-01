import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import crypto from "node:crypto";
import type { AppConfig } from "../config/app-config";
import {
  JournalStore,
  JournalUnavailableError,
} from "../journal/journal.store";
import {
  hashIntentPayload,
  RestrictionService,
} from "../journal/restriction.service";
import { OutboxRepository } from "../jobs/outbox.repository";
import { APP_CONFIG_TOKEN, PrismaService } from "../prisma/prisma.service";
import { HttpDomainError } from "./admission.service";
import { SessionService, sha256Hex } from "./session.service";

const IP_LIMIT_PER_HOUR = 10;
const EMAIL_MIN_INTERVAL_MS = 60_000;
const EMAIL_MAX_PER_HOUR = 3;

@Injectable()
export class RecoveryService {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(JournalStore) private readonly journal: JournalStore,
    @Inject(RestrictionService)
    private readonly restriction: RestrictionService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  deriveProof(params: {
    tenantId: string;
    challengeId: string;
    keyVersion: number;
    expiresAtMs: number;
  }): string {
    const msg = `recovery:${params.tenantId}:${params.challengeId}:${params.keyVersion}:${params.expiresAtMs}`;
    return crypto
      .createHmac("sha256", this.config.hmacSecret)
      .update(msg)
      .digest("base64url");
  }

  private async enforceIpLimit(ip: string, now: Date): Promise<void> {
    const ipHash = sha256Hex(ip || "unknown");
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO recovery_ip_buckets (ip_hash, window_start, count, updated_at)
        VALUES (${ipHash}, ${now}, 0, ${now})
        ON CONFLICT (ip_hash) DO NOTHING
      `;
      const rows = await tx.$queryRaw<
        Array<{ window_start: Date; count: number }>
      >`
        SELECT window_start, count
        FROM recovery_ip_buckets
        WHERE ip_hash = ${ipHash}
        FOR UPDATE
      `;
      const row = rows[0];
      const elapsed = now.getTime() - row.window_start.getTime();
      if (elapsed >= 3_600_000) {
        await tx.$executeRaw`
          UPDATE recovery_ip_buckets
          SET window_start = ${now}, count = 1, updated_at = ${now}
          WHERE ip_hash = ${ipHash}
        `;
        return { allowed: true, retryAfterSec: 0 };
      }
      if (row.count >= IP_LIMIT_PER_HOUR) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((3_600_000 - elapsed) / 1000),
        );
        return { allowed: false, retryAfterSec };
      }
      await tx.$executeRaw`
        UPDATE recovery_ip_buckets
        SET count = count + 1, updated_at = ${now}
        WHERE ip_hash = ${ipHash}
      `;
      return { allowed: true, retryAfterSec: 0 };
    });

    if (!result.allowed) {
      throw new HttpDomainError(
        429,
        "service_limit",
        "Too many recovery requests",
        {
          "X-RateLimit-Source": "rouca",
          "Retry-After": String(result.retryAfterSec),
        },
      );
    }
  }

  async requestRecovery(params: {
    email: string;
    ip: string;
  }): Promise<{ status: "accepted" }> {
    const now = this.sessions.now();
    await this.enforceIpLimit(params.ip, now);

    const normalizedEmail = params.email.trim().toLowerCase();
    const tenant = await this.prisma.tenant.findFirst({
      where: {
        recoveryEmail: normalizedEmail,
        status: "active",
      },
      select: { id: true, sessionEpoch: true },
    });

    if (!tenant) {
      return { status: "accepted" };
    }

    const emailHash = sha256Hex(normalizedEmail);
    const challengeId = crypto.randomUUID();
    const keyVersion = 1;
    const expiresAt = new Date(now.getTime() + this.config.recoveryProofTtlMs);
    const proof = this.deriveProof({
      tenantId: tenant.id,
      challengeId,
      keyVersion,
      expiresAtMs: expiresAt.getTime(),
    });
    const proofDigest = sha256Hex(proof);

    await this.prisma.$transaction(async (tx) => {
      const eligible = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM tenants WHERE id = ${tenant.id}
          AND status = 'active' AND recovery_email = ${normalizedEmail} FOR UPDATE
      `;
      if (!eligible.length || (await this.hasPendingRevocation(tx, tenant.id)))
        return;
      await tx.$executeRaw`
        INSERT INTO recovery_email_quotas (email_hash, window_start, window_count, updated_at)
        VALUES (${emailHash}, ${now}, 0, ${now})
        ON CONFLICT (email_hash) DO NOTHING
      `;
      const quotas = await tx.$queryRaw<
        Array<{
          last_reserved_at: Date | null;
          window_start: Date;
          window_count: number;
        }>
      >`
        SELECT last_reserved_at, window_start, window_count
        FROM recovery_email_quotas
        WHERE email_hash = ${emailHash}
        FOR UPDATE
      `;
      const q = quotas[0];
      if (
        q.last_reserved_at &&
        now.getTime() - q.last_reserved_at.getTime() < EMAIL_MIN_INTERVAL_MS
      ) {
        return;
      }

      const inSameHour = now.getTime() - q.window_start.getTime() < 3_600_000;
      const currentHourCount = inSameHour ? q.window_count : 0;
      if (currentHourCount >= EMAIL_MAX_PER_HOUR) {
        return;
      }

      await tx.$executeRaw`
        UPDATE recovery_email_quotas
        SET last_reserved_at = ${now},
            window_start = ${inSameHour ? q.window_start : now},
            window_count = ${currentHourCount + 1},
            updated_at = ${now}
        WHERE email_hash = ${emailHash}
      `;

      // New challenge invalidates prior pending challenges for this tenant
      await tx.recoveryChallenge.updateMany({
        where: {
          tenantId: tenant.id,
          status: { in: ["pending", "sending", "send_ambiguous"] },
        },
        data: { status: "invalidated" },
      });

      await tx.recoveryChallenge.create({
        data: {
          id: challengeId,
          tenantId: tenant.id,
          proofDigest,
          keyVersion,
          emailHash,
          status: "pending",
          expiresAt,
          createdAt: now,
        },
      });

      // Payload strictly allowlisted: zero email, zero proof, zero URL
      await this.outbox.enqueueTx(tx, {
        scopeType: "tenant",
        tenantId: tenant.id,
        jobType: "recovery.send.v1",
        payloadVersion: 1,
        targetType: "challenge",
        targetId: challengeId,
        expectedVersion: keyVersion,
        dedupKey: `recovery_send:${challengeId}`,
        payload: {
          tenantId: tenant.id,
          targetId: challengeId,
          challengeId,
          version: keyVersion,
        },
        deadlineAt: expiresAt,
        maxAttempts: 3,
      });
    });

    return { status: "accepted" };
  }

  async hasPendingRevocation(
    tx: Prisma.TransactionClient,
    tenantId: string,
  ): Promise<boolean> {
    return Boolean(
      await tx.restrictionIntent.findFirst({
        where: { tenantId, kind: "session_revoke", status: "pending" },
        select: { id: true },
      }),
    );
  }

  async tryReserveWorkerSendSlotTx(
    tx: Prisma.TransactionClient,
    emailHash: string,
    now: Date,
  ): Promise<boolean> {
    await tx.$executeRaw`
      INSERT INTO recovery_email_quotas (email_hash, window_start, window_count, updated_at)
      VALUES (${emailHash}, ${now}, 0, ${now})
      ON CONFLICT (email_hash) DO NOTHING
    `;
    const rows = await tx.$queryRaw<
      Array<{
        sent_last_at: Date | null;
        sent_window_start: Date | null;
        sent_window_count: number;
      }>
    >`
      SELECT sent_last_at, sent_window_start, sent_window_count
      FROM recovery_email_quotas
      WHERE email_hash = ${emailHash}
      FOR UPDATE
    `;
    const r = rows[0];
    if (
      r.sent_last_at &&
      now.getTime() - r.sent_last_at.getTime() < EMAIL_MIN_INTERVAL_MS
    ) {
      return false;
    }
    const inSameHour =
      r.sent_window_start !== null &&
      now.getTime() - r.sent_window_start.getTime() < 3_600_000;
    const count = inSameHour ? r.sent_window_count : 0;
    if (count >= EMAIL_MAX_PER_HOUR) {
      return false;
    }

    await tx.$executeRaw`
      UPDATE recovery_email_quotas
      SET sent_last_at = ${now},
          sent_window_start = ${inSameHour ? r.sent_window_start : now},
          sent_window_count = ${count + 1},
          updated_at = ${now}
      WHERE email_hash = ${emailHash}
    `;
    return true;
  }

  async confirmRecovery(params: { proof: string }): Promise<{
    rawSessionToken: string;
    tenantId: string;
    ownerId: string;
  }> {
    const now = this.sessions.now();
    const proofDigest = sha256Hex(params.proof);
    const operationId = `rec_confirm_${crypto.randomUUID()}`;

    const reference = await this.prisma.recoveryChallenge.findUnique({
      where: { proofDigest },
      select: { tenantId: true },
    });
    if (!reference)
      throw new HttpDomainError(
        400,
        "invalid_recovery_proof",
        "Recovery proof is invalid or expired",
      );
    const consumed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${reference.tenantId} FOR UPDATE`;
      const challenges = await tx.$queryRaw<
        Array<{
          id: string;
          tenant_id: string;
          status: string;
          expires_at: Date;
        }>
      >`
        SELECT id, tenant_id, status, expires_at
        FROM recovery_challenges
        WHERE proof_digest = ${proofDigest}
        FOR UPDATE
      `;
      const ch = challenges[0];
      if (
        !ch ||
        ch.status !== "pending" ||
        now.getTime() >= ch.expires_at.getTime()
      ) {
        throw new HttpDomainError(
          400,
          "invalid_recovery_proof",
          "Recovery proof is invalid or expired",
        );
      }

      const tenants = await tx.$queryRaw<
        Array<{
          id: string;
          owner_id: string;
          status: string;
          session_epoch: number;
        }>
      >`
        SELECT id, owner_id, status, session_epoch
        FROM tenants
        WHERE id = ${ch.tenant_id}
        FOR UPDATE
      `;
      const tenant = tenants[0];
      if (!tenant || tenant.status !== "active") {
        throw new HttpDomainError(
          400,
          "invalid_recovery_proof",
          "Recovery proof is invalid or expired",
        );
      }

      const pendingRevoke = await tx.restrictionIntent.findFirst({
        where: {
          tenantId: tenant.id,
          kind: "session_revoke",
          status: "pending",
        },
        select: { id: true },
      });
      if (pendingRevoke) {
        throw new HttpDomainError(
          400,
          "invalid_recovery_proof",
          "Recovery proof is invalid or expired",
        );
      }

      const newEpoch = tenant.session_epoch + 1;
      const payloadHash = hashIntentPayload({
        kind: "session_revoke",
        tenantId: tenant.id,
        operationId,
      });

      await tx.recoveryChallenge.update({
        where: { id: ch.id },
        data: {
          status: "consumed",
          consumedAt: now,
          operationId,
        },
      });
      await tx.tenant.update({
        where: { id: tenant.id },
        data: { sessionEpoch: newEpoch },
      });
      await tx.ownerSession.updateMany({
        where: { tenantId: tenant.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.restrictionIntent.create({
        data: {
          operationId,
          tenantId: tenant.id,
          kind: "session_revoke",
          objectType: "tenant",
          objectId: tenant.id,
          payloadHash,
          minVersion: newEpoch,
          status: "pending",
        },
      });
      await this.outbox.enqueueTx(tx, {
        scopeType: "tenant",
        tenantId: tenant.id,
        jobType: "restriction.reconcile.v1",
        payloadVersion: 1,
        targetType: "tenant",
        targetId: tenant.id,
        expectedVersion: newEpoch,
        dedupKey: `restriction:${operationId}`,
        payload: {
          tenantId: tenant.id,
          targetId: tenant.id,
          operationId,
          objectType: "tenant",
          version: newEpoch,
        },
        deadlineAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        maxAttempts: 5,
      });

      return {
        challengeId: ch.id,
        tenantId: tenant.id,
        ownerId: tenant.owner_id,
        newEpoch,
        payloadHash,
      };
    });

    // Step 2: Publish durable session_revoke marker before issuing replacement session
    let published;
    try {
      published = this.journal.publishMarkerWithRetry({
        operationId,
        payloadHash: consumed.payloadHash,
        tenantId: consumed.tenantId,
        kind: "session_revoke",
        objectType: "tenant",
        objectId: consumed.tenantId,
        minVersion: consumed.newEpoch,
      });
    } catch (err: unknown) {
      if (err instanceof JournalUnavailableError) {
        await this.prisma.recoveryChallenge.update({
          where: { id: consumed.challengeId },
          data: { status: "journal_pending" },
        });
        throw new HttpDomainError(
          503,
          "journal_pending",
          "Recovery consumed; awaiting durable journal confirmation",
        );
      }
      throw err;
    }

    // Step 3: Finalize DB intent & issue replacement 24h session in same transaction
    await this.restriction.finalizeMarkerInDb({
      operationId,
      kind: "session_revoke",
      tenantId: consumed.tenantId,
      objectType: "tenant",
      objectId: consumed.tenantId,
      minVersion: consumed.newEpoch,
      journalSeq: published.record.seq,
      journalHash: published.record.hash,
    });

    const issued = await this.prisma.$transaction(async (tx) => {
      const latestTenant = await tx.tenant.findUniqueOrThrow({
        where: { id: consumed.tenantId },
        select: { status: true, sessionEpoch: true },
      });
      if (
        latestTenant.status !== "active" ||
        latestTenant.sessionEpoch !== consumed.newEpoch
      ) {
        throw new HttpDomainError(
          400,
          "invalid_recovery_proof",
          "Account is no longer active",
        );
      }
      return this.sessions.issueSessionTx(tx, {
        tenantId: consumed.tenantId,
        ownerId: consumed.ownerId,
        epoch: consumed.newEpoch,
      });
    });

    return {
      rawSessionToken: issued.rawToken,
      tenantId: consumed.tenantId,
      ownerId: consumed.ownerId,
    };
  }
}
