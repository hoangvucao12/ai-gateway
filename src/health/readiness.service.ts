import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

export type ReadinessStatus =
  | { ready: true }
  | { ready: false; reason: string };

@Injectable()
export class ReadinessService {
  private journalHealthy = false;
  private journalReason: string | null = "restore_pending";
  private restoreRunner: (() => Promise<void>) | null = null;
  private restoreInFlight: Promise<void> | null = null;

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  registerRestoreRunner(runner: () => Promise<void>): void {
    this.restoreRunner = runner;
  }

  setJournalStatus(healthy: boolean, reason: string | null = null): void {
    this.journalHealthy = healthy;
    this.journalReason = healthy ? null : reason ?? "journal_unavailable";
  }

  async evaluate(): Promise<ReadinessStatus> {
    const db = await this.prisma.checkHealth();
    if (!db.ok) {
      return { ready: false, reason: db.reason };
    }
    if (!this.journalHealthy && this.journalReason === "restore_pending" && this.restoreRunner) {
      if (!this.restoreInFlight) {
        this.restoreInFlight = this.restoreRunner().finally(() => {
          this.restoreInFlight = null;
        });
      }
      await this.restoreInFlight;
    }
    if (!this.journalHealthy) {
      return { ready: false, reason: this.journalReason ?? "journal_unavailable" };
    }
    return { ready: true };
  }
}
