import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import crypto from "node:crypto";
import { parseCookieHeader, SESSION_COOKIE_NAME } from "../common/cookies";
import type { AppConfig } from "../config/app-config";
import {
  JournalStore,
  JournalUnavailableError,
} from "../journal/journal.store";
import {
  hashIntentPayload,
  JournalPendingError,
  RestrictionService,
} from "../journal/restriction.service";
import { OutboxRepository } from "../jobs/outbox.repository";
import { APP_CONFIG_TOKEN, PrismaService } from "../prisma/prisma.service";

export interface AuthenticatedOwner {
  sessionId: string;
  tenantId: string;
  ownerId: string;
  csrfToken: string;
  epoch: number;
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

@Injectable()
export class SessionService {
  private clock: () => Date = () => new Date();

  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(JournalStore) private readonly journal: JournalStore,
    @Inject(RestrictionService)
    private readonly restriction: RestrictionService,
  ) {}

  setClockForTest(fn: () => Date): void {
    this.clock = fn;
  }

  now(): Date {
    return this.clock();
  }

  async issueSessionTx(
    tx: Prisma.TransactionClient,
    params: { tenantId: string; ownerId: string; epoch: number },
  ): Promise<{ rawToken: string; csrfToken: string; expiresAt: Date }> {
    const tenants = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM tenants WHERE id = ${params.tenantId} AND owner_id = ${params.ownerId}
        AND status = 'active' AND session_epoch = ${params.epoch} FOR UPDATE
    `;
    if (!tenants.length) throw new Error("Session epoch or tenant changed");
    const pending = await tx.restrictionIntent.findFirst({
      where: {
        tenantId: params.tenantId,
        kind: "session_revoke",
        status: "pending",
      },
      select: { operationId: true },
    });
    if (pending)
      throw new JournalPendingError(
        pending.operationId,
        "session_revoke_pending",
      );
    const rawToken = crypto.randomBytes(32).toString("base64url");
    const csrfToken = crypto.randomBytes(24).toString("base64url");
    const tokenDigest = sha256Hex(rawToken);
    const issuedAt = this.now();
    const expiresAt = new Date(issuedAt.getTime() + this.config.sessionTtlMs);

    await tx.ownerSession.create({
      data: {
        tokenDigest,
        csrfToken,
        tenantId: params.tenantId,
        ownerId: params.ownerId,
        epoch: params.epoch,
        expiresAt,
        createdAt: issuedAt,
      },
    });

    return { rawToken, csrfToken, expiresAt };
  }

  async authenticateCookieHeader(
    cookieHeader: string | undefined,
  ): Promise<AuthenticatedOwner | null> {
    const cookies = parseCookieHeader(cookieHeader);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (!rawToken) return null;

    const tokenDigest = sha256Hex(rawToken);
    const session = await this.prisma.ownerSession.findUnique({
      where: { tokenDigest },
      include: { tenant: true },
    });
    if (!session) return null;

    const now = this.now();
    if (session.revokedAt !== null) return null;
    // Hard expiry from issue time; never extended by activity.
    if (now.getTime() >= session.expiresAt.getTime()) return null;
    if (session.tenant.status !== "active") return null;
    if (session.epoch !== session.tenant.sessionEpoch) return null;

    return {
      sessionId: session.id,
      tenantId: session.tenantId,
      ownerId: session.ownerId,
      csrfToken: session.csrfToken,
      epoch: session.epoch,
    };
  }

  async revokeAllSessions(params: {
    tenantId: string;
    operationId?: string;
  }): Promise<{ newEpoch: number }> {
    const operationId =
      params.operationId ?? `revoke_${params.tenantId}_${crypto.randomUUID()}`;
    const payloadHash = hashIntentPayload({
      kind: "session_revoke",
      tenantId: params.tenantId,
      operationId,
    });

    const prepared = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.restrictionIntent.findUnique({
        where: { operationId },
      });
      if (existing) {
        return { newEpoch: existing.minVersion };
      }

      const rows = await tx.$queryRaw<
        Array<{ id: string; status: string; session_epoch: number }>
      >`
        SELECT id, status, session_epoch
        FROM tenants
        WHERE id = ${params.tenantId}
        FOR UPDATE
      `;
      const tenant = rows[0];
      if (!tenant || tenant.status !== "active") {
        throw new Error("Tenant unavailable");
      }

      const newEpoch = tenant.session_epoch + 1;
      const now = this.now();
      await tx.tenant.update({
        where: { id: params.tenantId },
        data: { sessionEpoch: newEpoch },
      });
      await tx.recoveryChallenge.updateMany({
        where: {
          tenantId: params.tenantId,
          status: { in: ["pending", "sending", "send_ambiguous"] },
        },
        data: { status: "invalidated" },
      });
      await tx.ownerSession.updateMany({
        where: { tenantId: params.tenantId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.restrictionIntent.create({
        data: {
          operationId,
          tenantId: params.tenantId,
          kind: "session_revoke",
          objectType: "tenant",
          objectId: params.tenantId,
          payloadHash,
          minVersion: newEpoch,
          status: "pending",
        },
      });
      await this.outbox.enqueueTx(tx, {
        scopeType: "tenant",
        tenantId: params.tenantId,
        jobType: "restriction.reconcile.v1",
        payloadVersion: 1,
        targetType: "tenant",
        targetId: params.tenantId,
        expectedVersion: newEpoch,
        dedupKey: `restriction:${operationId}`,
        payload: {
          tenantId: params.tenantId,
          targetId: params.tenantId,
          operationId,
          objectType: "tenant",
          version: newEpoch,
        },
        deadlineAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        maxAttempts: 5,
      });

      return { newEpoch };
    });

    let published;
    try {
      published = this.journal.publishMarkerWithRetry({
        operationId,
        payloadHash,
        tenantId: params.tenantId,
        kind: "session_revoke",
        objectType: "tenant",
        objectId: params.tenantId,
        minVersion: prepared.newEpoch,
      });
    } catch (err: unknown) {
      if (err instanceof JournalUnavailableError) {
        throw new JournalPendingError(operationId, err.reason);
      }
      throw err;
    }

    await this.restriction.finalizeMarkerInDb({
      operationId,
      kind: "session_revoke",
      tenantId: params.tenantId,
      objectType: "tenant",
      objectId: params.tenantId,
      minVersion: prepared.newEpoch,
      journalSeq: published.record.seq,
      journalHash: published.record.hash,
    });

    return { newEpoch: prepared.newEpoch };
  }
}
