import { Inject, Injectable, OnModuleInit } from "@nestjs/common";
import type { AppConfig } from "../config/app-config";
import { JournalStore, OperationConflictError } from "../journal/journal.store";
import { hashIntentPayload } from "../journal/restriction.service";
import { APP_CONFIG_TOKEN, PrismaService } from "../prisma/prisma.service";
import { OutboxRepository } from "./outbox.repository";
import { RestrictionReconcileService } from "./restriction-reconcile";
import { NonRetryableJobError, OutboxWorker } from "./worker";

@Injectable()
export class AdmissionReconcileService implements OnModuleInit {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(OutboxWorker) private readonly worker: OutboxWorker,
    @Inject(JournalStore) private readonly journal: JournalStore,
    @Inject(RestrictionReconcileService)
    private readonly restrictionReconcile: RestrictionReconcileService,
  ) {}

  onModuleInit(): void {
    this.restrictionReconcile.registerReplayHook(async (markers) => {
      const slotMarkers = markers.filter(
        (m) => m.kind === "pilot_slot" || m.kind === "pilot_slot_cancelled",
      );
      if (slotMarkers.length === 0) return;

      await this.prisma.$transaction(async (tx) => {
        for (const m of slotMarkers) {
          if (m.kind === "pilot_slot_cancelled") {
            await tx.pilotSlot.updateMany({
              where: { operationId: m.operationId, status: "pending" },
              data: { status: "released" },
            });
            continue;
          }
          const slotNumber = m.slotNumber ?? m.minVersion;
          const githubIdHmac = m.subjectHmac;
          if (!githubIdHmac) continue;

          const tenant = await tx.tenant.findUnique({
            where: { githubIdHmac },
            select: { id: true },
          });

          await tx.pilotSlot.upsert({
            where: { operationId: m.operationId },
            create: {
              id: m.objectId,
              slotNumber,
              operationId: m.operationId,
              tenantId: tenant?.id ?? null,
              githubIdHmac,
              status: tenant ? "active" : "orphaned_slot",
              journalSeq: m.seq,
              journalHash: m.hash,
            },
            update: {
              tenantId: tenant?.id ?? null,
              status: tenant ? "active" : "orphaned_slot",
              journalSeq: m.seq,
              journalHash: m.hash,
            },
          });
        }

        const counts = await tx.$queryRaw<Array<{ used: bigint }>>`
          SELECT COUNT(*) FILTER (WHERE status IN ('pending', 'active', 'orphaned_slot')) AS used
          FROM pilot_slots
        `;
        await tx.pilotControl.upsert({
          where: { id: "pilot" },
          create: {
            id: "pilot",
            cap: this.config.pilotCap,
            allocatedCount: Number(counts[0].used),
          },
          update: {
            cap: this.config.pilotCap,
            allocatedCount: Number(counts[0].used),
          },
        });
      });
    });

    // Reconcile pending admission slot; NEVER issues a session.
    this.worker.registerHandler(
      "pilot.admission.reconcile.v1",
      1,
      async (job) => {
        const opId = job.payload.operationId;
        const slotId = job.payload.slotId;
        if (typeof opId !== "string" || typeof slotId !== "string") {
          throw new NonRetryableJobError("invalid_admission_payload");
        }

        const slot = await this.prisma.pilotSlot.findUnique({
          where: { id: slotId },
        });
        if (
          !slot ||
          slot.operationId !== opId ||
          job.targetId !== slotId ||
          job.tenantId !== null ||
          job.expectedVersion !== slot.slotNumber
        ) {
          throw new NonRetryableJobError("invalid_admission_slot");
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

        let published = this.journal.findPublishedByOperationId(opId);
        if (!published) {
          // The same operation ID prevents a late callback from publishing a released slot.
          try {
            published = this.journal.publishMarkerWithRetry({
              operationId: opId,
              payloadHash: hashIntentPayload({
                kind: "pilot_slot_cancelled",
                operationId: opId,
              }),
              tenantId: null,
              kind: "pilot_slot_cancelled",
              objectType: "slot",
              objectId: slot.id,
              minVersion: slot.slotNumber,
            }).record;
          } catch (error: unknown) {
            if (!(error instanceof OperationConflictError)) throw error;
            published = this.journal.findPublishedByOperationId(opId);
          }
        }
        if (
          !published ||
          published.objectId !== slot.id ||
          (published.kind !== "pilot_slot" &&
            published.kind !== "pilot_slot_cancelled")
        ) {
          throw new NonRetryableJobError("admission_marker_conflict");
        }
        const marker = published;
        await this.prisma.$transaction(async (tx) => {
          if (marker.kind === "pilot_slot") {
            const tenant = await tx.tenant.findUnique({
              where: { githubIdHmac: slot.githubIdHmac },
              select: { id: true },
            });
            await tx.pilotSlot.update({
              where: { id: slot.id },
              data: {
                tenantId: tenant?.id ?? null,
                status: tenant ? "active" : "orphaned_slot",
                journalSeq: marker.seq,
                journalHash: marker.hash,
              },
            });
            await tx.restrictionIntent.updateMany({
              where: { operationId: opId },
              data: {
                tenantId: tenant?.id ?? null,
                status: "completed",
                journalSeq: marker.seq,
                journalHash: marker.hash,
              },
            });
          } else {
            await tx.pilotSlot.updateMany({
              where: { id: slot.id, status: "pending" },
              data: { status: "released" },
            });
            await tx.restrictionIntent.updateMany({
              where: { operationId: opId },
              data: {
                status: "completed",
                journalSeq: marker.seq,
                journalHash: marker.hash,
              },
            });
          }

          const ok = await this.outbox.completeWithCasTx(tx, lease);
          if (!ok) {
            throw new Error("CAS_CONFLICT");
          }
        });
      },
    );
  }
}
