import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { randomInt, randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { OutboxJobRecord, OutboxRepository } from "./outbox.repository";

export class NonRetryableJobError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export type OutboxJobHandler = (job: OutboxJobRecord) => Promise<void>;

@Injectable()
export class OutboxWorker implements OnModuleDestroy {
  private readonly handlers = new Map<string, OutboxJobHandler>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private clock: () => Date = () => new Date();

  constructor(
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  setClockForTest(fn: () => Date): void {
    this.clock = fn;
  }

  registerHandler(
    jobType: string,
    payloadVersion: number,
    handler: OutboxJobHandler,
  ): void {
    this.handlers.set(`${jobType}@v${payloadVersion}`, handler);
  }

  startPolling(intervalMs = 500): void {
    if (this.timer) return;
    const workerId = `worker-${randomUUID().slice(0, 8)}`;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = true;
      this.runOnce(workerId)
        .catch(() => {})
        .finally(() => {
          this.running = false;
        });
    }, intervalMs);
    this.timer.unref();
  }

  stopPolling(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopPolling();
  }

  async runOnce(
    workerId = `worker-${randomUUID().slice(0, 8)}`,
    leaseMs = 30_000,
  ): Promise<number> {
    const jobs = await this.outbox.claimDue({ workerId, leaseMs, limit: 10 });
    let processed = 0;

    for (const job of jobs) {
      const key = `${job.jobType}@v${job.payloadVersion}`;
      const handler = this.handlers.get(key);
      if (!handler) {
        await this.outbox.quarantineWithCas({
          jobId: job.id,
          leaseOwner: job.leaseOwner!,
          leaseGeneration: job.leaseGeneration,
          errorCode: "unknown_job_contract",
        });
        processed += 1;
        continue;
      }

      if (this.clock() > job.deadlineAt) {
        await this.outbox.quarantineWithCas({
          jobId: job.id,
          leaseOwner: job.leaseOwner!,
          leaseGeneration: job.leaseGeneration,
          errorCode: "deadline_exceeded",
        });
        processed += 1;
        continue;
      }

      try {
        if (job.scopeType === "tenant") {
          const tenant = await this.prisma.tenant.findUnique({
            where: { id: job.tenantId! },
            select: { id: true, status: true },
          });
          if (!tenant) {
            throw new NonRetryableJobError("tenant_not_found");
          }
          if (job.targetType === "tenant" && job.targetId !== job.tenantId) {
            throw new NonRetryableJobError("cross_tenant_target_forbidden");
          }
          const payloadTenant = job.payload.tenantId;
          if (
            typeof payloadTenant === "string" &&
            payloadTenant !== job.tenantId
          ) {
            throw new NonRetryableJobError("cross_tenant_payload_forbidden");
          }
        }

        await handler(job);
        processed += 1;
      } catch (err: unknown) {
        if (err instanceof NonRetryableJobError) {
          await this.outbox.quarantineWithCas({
            jobId: job.id,
            leaseOwner: job.leaseOwner!,
            leaseGeneration: job.leaseGeneration,
            errorCode: err.code,
          });
        } else {
          const errorCode =
            err instanceof Error && err.message === "CROSS_TENANT_FORBIDDEN"
              ? "cross_tenant_target_forbidden"
              : "transient_job_error";
          if (errorCode === "cross_tenant_target_forbidden") {
            await this.outbox.quarantineWithCas({
              jobId: job.id,
              leaseOwner: job.leaseOwner!,
              leaseGeneration: job.leaseGeneration,
              errorCode,
            });
          } else {
            const base = Math.min(
              60_000,
              1000 * 2 ** Math.max(0, job.attempts - 1),
            );
            const jitter = randomInt(0, 250);
            await this.outbox.releaseForRetry({
              jobId: job.id,
              leaseOwner: job.leaseOwner!,
              leaseGeneration: job.leaseGeneration,
              errorCode,
              backoffMs: base + jitter,
            });
          }
        }
        processed += 1;
      }
    }

    return processed;
  }
}
