import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import type { AppConfig } from "../config/app-config";
import { MailSinkService } from "../identity/mail.sink";
import { RecoveryService } from "../identity/recovery.service";
import { SessionService } from "../identity/session.service";
import { APP_CONFIG_TOKEN, PrismaService } from "../prisma/prisma.service";
import { OutboxRepository } from "./outbox.repository";
import { NonRetryableJobError, OutboxWorker } from "./worker";

@Injectable()
export class RecoverySendJobService implements OnModuleInit {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(OutboxWorker) private readonly worker: OutboxWorker,
    @Inject(RecoveryService) private readonly recovery: RecoveryService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(MailSinkService) private readonly mailSink: MailSinkService,
  ) {}

  onModuleInit(): void {
    this.worker.registerHandler("recovery.send.v1", 1, async (job) => {
      const challengeId = job.payload.challengeId;
      const tenantId = job.tenantId;
      if (
        typeof challengeId !== "string" ||
        challengeId !== job.targetId ||
        !tenantId
      ) {
        throw new NonRetryableJobError("invalid_recovery_job_payload");
      }

      const lease = {
        jobId: job.id,
        leaseOwner: job.leaseOwner!,
        leaseGeneration: job.leaseGeneration,
        tenantId,
        expectedVersion: job.expectedVersion,
      };
      const now = this.sessions.now();
      const prepared = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId} FOR UPDATE`;
        if (!(await this.outbox.hasLeaseTx(tx, lease))) return;
        const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant || tenant.status !== "active" || !tenant.recoveryEmail) {
          throw new NonRetryableJobError("tenant_ineligible_for_recovery");
        }
        if (await this.recovery.hasPendingRevocation(tx, tenant.id)) {
          throw new NonRetryableJobError(
            "recovery_blocked_during_pending_revoke",
          );
        }

        const challenge = await tx.recoveryChallenge.findFirst({
          where: { id: challengeId, tenantId, keyVersion: job.expectedVersion },
        });
        if (
          !challenge ||
          challenge.expiresAt <= now ||
          challenge.status === "invalidated" ||
          challenge.status === "consumed"
        ) {
          await this.outbox.completeWithCasTx(tx, lease);
          return;
        }
        // An expired lease may have sent mail after recording its intent.
        if (
          challenge.status === "sending" ||
          challenge.status === "send_ambiguous"
        ) {
          await tx.recoveryChallenge.update({
            where: { id: challengeId },
            data: { status: "send_ambiguous" },
          });
          return { ambiguous: true } as const;
        }
        if (challenge.status !== "pending") {
          await this.outbox.completeWithCasTx(tx, lease);
          return;
        }
        if (
          !(await this.recovery.tryReserveWorkerSendSlotTx(
            tx,
            challenge.emailHash,
            now,
          ))
        ) {
          await tx.recoveryChallenge.update({
            where: { id: challengeId },
            data: { status: "invalidated" },
          });
          await this.outbox.completeWithCasTx(tx, lease);
          return;
        }
        await tx.recoveryChallenge.update({
          where: { id: challengeId },
          data: { status: "sending" },
        });
        return {
          ambiguous: false,
          challenge,
          email: tenant.recoveryEmail,
        } as const;
      });
      if (!prepared) return;
      if (prepared.ambiguous)
        throw new NonRetryableJobError("mail_delivery_ambiguous");

      const expiresAtMs = prepared.challenge.expiresAt.getTime();
      const proof = this.recovery.deriveProof({
        tenantId,
        challengeId,
        keyVersion: prepared.challenge.keyVersion,
        expiresAtMs,
      });
      const url = new URL("/recovery", this.config.origin);
      url.searchParams.set("proof", proof);
      let sent = false;
      const allowed = await this.prisma.recoveryChallenge.findFirst({
        where: {
          id: challengeId,
          tenantId,
          status: "sending",
          expiresAt: { gt: this.sessions.now() },
          tenant: { status: "active", recoveryEmail: prepared.email },
        },
        select: { id: true },
      });
      if (allowed) {
        try {
          await this.mailSink.sendRecoveryLink({
            to: prepared.email,
            url: url.toString(),
            idempotencyKey: challengeId,
            sentAt: now,
          });
          sent = true;
        } catch {
          // A failure after calling the sender may have delivered the message.
        }
      }

      await this.prisma.$transaction(async (tx) => {
        if (!(await this.outbox.hasLeaseTx(tx, lease))) return;
        await tx.recoveryChallenge.updateMany({
          where: { id: challengeId, tenantId, status: "sending" },
          data: {
            status: sent
              ? "pending"
              : allowed
                ? "send_ambiguous"
                : "invalidated",
          },
        });
        if (sent || !allowed) await this.outbox.completeWithCasTx(tx, lease);
      });
      if (allowed && !sent)
        throw new NonRetryableJobError("mail_delivery_ambiguous");
    });
  }
}
