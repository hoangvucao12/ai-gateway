import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import type { AppConfig } from "../config/app-config";
import { ReadinessService } from "../health/readiness.service";
import {
  JournalObjectRecord,
  JournalMarkerKind,
  JournalStore,
  JournalUnavailableError,
} from "../journal/journal.store";
import { APP_CONFIG_TOKEN, PrismaService } from "../prisma/prisma.service";
import { OutboxRepository } from "./outbox.repository";
import { NonRetryableJobError, OutboxWorker } from "./worker";

export type JournalReplayHook = (
  markers: JournalObjectRecord[],
) => Promise<void>;

@Injectable()
export class RestrictionReconcileService implements OnModuleInit {
  private readonly replayHooks: JournalReplayHook[] = [];

  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(OutboxWorker) private readonly worker: OutboxWorker,
    @Inject(JournalStore) private readonly journal: JournalStore,
    @Inject(ReadinessService) private readonly readiness: ReadinessService,
  ) {
    this.readiness.registerRestoreRunner(async () => {
      await this.restoreAndVerifyReadiness();
    });
  }

  registerReplayHook(hook: JournalReplayHook): void {
    this.replayHooks.push(hook);
  }

  onModuleInit(): void {
    this.worker.registerHandler("restriction.reconcile.v1", 1, async (job) => {
      const opId = job.payload.operationId;
      if (typeof opId !== "string" || !opId) {
        throw new NonRetryableJobError("missing_operation_id");
      }

      const intent = await this.prisma.restrictionIntent.findUnique({
        where: { operationId: opId },
      });
      if (!intent) {
        throw new NonRetryableJobError("intent_not_found");
      }
      if (
        intent.tenantId !== job.tenantId ||
        intent.objectId !== job.targetId ||
        intent.minVersion !== job.expectedVersion
      ) {
        throw new NonRetryableJobError("cross_tenant_intent_forbidden");
      }

      const lease = {
        jobId: job.id,
        leaseOwner: job.leaseOwner!,
        leaseGeneration: job.leaseGeneration,
        tenantId: job.tenantId,
        expectedVersion: job.expectedVersion,
      };
      if (
        !(await this.prisma.$transaction((tx) =>
          this.outbox.hasLeaseTx(tx, lease),
        ))
      )
        return;

      // Publish or locate marker in off-host journal
      let published;
      try {
        published = this.journal.publishMarkerWithRetry({
          operationId: intent.operationId,
          payloadHash: intent.payloadHash,
          tenantId: intent.tenantId,
          kind: intent.kind as JournalMarkerKind,
          objectType: intent.objectType,
          objectId: intent.objectId,
          minVersion: intent.minVersion,
        });
      } catch (err: unknown) {
        if (err instanceof JournalUnavailableError) {
          throw err;
        }
        throw new NonRetryableJobError("journal_conflict");
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.restrictionIntent.update({
          where: { id: intent.id },
          data: {
            status: "completed",
            journalSeq: published.record.seq,
            journalHash: published.record.hash,
          },
        });

        if (intent.kind === "policy_floor" && intent.tenantId) {
          await tx.$executeRaw`
            UPDATE policy_scopes
            SET min_policy_version = GREATEST(min_policy_version, ${intent.minVersion}),
                policy_version = GREATEST(policy_version, ${intent.minVersion}),
                updated_at = NOW()
            WHERE tenant_id = ${intent.tenantId}
              AND object_type = ${intent.objectType}
              AND object_id = ${intent.objectId}
          `;
        } else if (intent.kind === "session_revoke" && intent.tenantId) {
          await tx.$executeRaw`
            UPDATE tenants
            SET session_epoch = GREATEST(session_epoch, ${intent.minVersion}),
                updated_at = NOW()
            WHERE id = ${intent.tenantId}
          `;
        }

        const ok = await this.outbox.completeWithCasTx(tx, lease);
        if (!ok) {
          throw new Error("CAS_CONFLICT");
        }
      });
    });
  }

  async restoreAndVerifyReadiness(): Promise<{
    ready: boolean;
    reason?: string;
    headSeq?: number;
  }> {
    this.readiness.setJournalStatus(false, "restore_pending");

    const dbHealth = await this.prisma.checkHealth();
    if (!dbHealth.ok) {
      return { ready: false, reason: dbHealth.reason };
    }

    const chain = this.journal.verifyChain();
    if (!chain.ok) {
      this.readiness.setJournalStatus(false, chain.reason);
      return { ready: false, reason: chain.reason };
    }

    const checkpoint = await this.prisma.serviceState.findUnique({
      where: { id: "primary" },
    });
    const committed = await this.prisma.restrictionIntent.findFirst({
      where: { status: "completed", journalSeq: { not: null } },
      orderBy: { journalSeq: "desc" },
      select: { journalSeq: true, journalHash: true },
    });
    const anchors = [
      {
        seq: checkpoint?.lastJournalSeq ?? 0,
        hash: checkpoint?.lastJournalHash ?? "GENESIS",
      },
      {
        seq: committed?.journalSeq ?? 0,
        hash: committed?.journalHash ?? "GENESIS",
      },
    ];
    if (
      anchors.some(
        ({ seq, hash }) =>
          (seq === 0 ? "GENESIS" : chain.markers[seq - 1]?.hash) !== hash,
      )
    ) {
      this.readiness.setJournalStatus(false, "journal_checkpoint_mismatch");
      return { ready: false, reason: "journal_checkpoint_mismatch" };
    }

    const maxPolicyFloors = new Map<string, number>();
    const maxSessionEpochs = new Map<string, number>();

    await this.prisma.$transaction(async (tx) => {
      for (const m of chain.markers) {
        if (m.kind === "policy_floor" && m.tenantId) {
          const scopeKey = `${m.tenantId}\0${m.objectType}\0${m.objectId}`;
          const prev = maxPolicyFloors.get(scopeKey) ?? 0;
          if (m.minVersion > prev) maxPolicyFloors.set(scopeKey, m.minVersion);
        } else if (m.kind === "session_revoke" && m.tenantId) {
          const prev = maxSessionEpochs.get(m.tenantId) ?? 0;
          if (m.minVersion > prev)
            maxSessionEpochs.set(m.tenantId, m.minVersion);
        }

        await tx.restrictionIntent.upsert({
          where: { operationId: m.operationId },
          create: {
            operationId: m.operationId,
            tenantId: m.tenantId,
            kind: m.kind,
            objectType: m.objectType,
            objectId: m.objectId,
            payloadHash: m.payloadHash,
            minVersion: m.minVersion,
            status: "completed",
            journalSeq: m.seq,
            journalHash: m.hash,
          },
          update: {
            status: "completed",
            journalSeq: m.seq,
            journalHash: m.hash,
          },
        });
      }

      for (const [scopeKey, floor] of maxPolicyFloors.entries()) {
        const [tenantId, objectType, objectId] = scopeKey.split("\0");
        await tx.$executeRaw`
          UPDATE policy_scopes
          SET min_policy_version = GREATEST(min_policy_version, ${floor}),
              status = CASE
                WHEN status = 'revoked' THEN 'revoked'
                WHEN policy_version < GREATEST(min_policy_version, ${floor}) THEN 'review_required'
                ELSE status
              END,
              updated_at = NOW()
          WHERE tenant_id = ${tenantId}
            AND object_type = ${objectType}
            AND object_id = ${objectId}
        `;
      }

      for (const [tenantId, epoch] of maxSessionEpochs.entries()) {
        await tx.$executeRaw`
          UPDATE recovery_challenges
          SET status = 'invalidated'
          WHERE tenant_id = ${tenantId}
            AND status IN ('pending', 'sending', 'send_ambiguous')
            AND EXISTS (SELECT 1 FROM tenants WHERE id = ${tenantId} AND session_epoch < ${epoch})
        `;
        await tx.$executeRaw`
          UPDATE tenants
          SET session_epoch = GREATEST(session_epoch, ${epoch}),
              updated_at = NOW()
          WHERE id = ${tenantId}
        `;
      }

      await tx.serviceState.upsert({
        where: { id: "primary" },
        create: {
          id: "primary",
          schemaVersion: 1,
          lastJournalSeq: chain.head.seq,
          lastJournalHash: chain.head.hash,
        },
        update: {
          lastJournalSeq: chain.head.seq,
          lastJournalHash: chain.head.hash,
        },
      });
    });

    for (const hook of this.replayHooks) {
      await hook(chain.markers);
    }

    this.readiness.setJournalStatus(true);
    if (this.config.startWorker) this.worker.startPolling();
    return { ready: true, headSeq: chain.head.seq };
  }
}
