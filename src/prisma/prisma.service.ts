import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

export const APP_CONFIG_TOKEN = "APP_CONFIG";

export type DbHealthResult =
  | { ok: true }
  | { ok: false; reason: "db_unavailable" | "schema_mismatch" };

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly pool: Pool;
  private readonly expectedMigrations: string[];
  private faultInjected = false;

  constructor(
    @Inject(APP_CONFIG_TOKEN)
    config: { databaseUrl: string; migrationsDir: string },
  ) {
    const pool = new Pool({
      connectionString: config.databaseUrl,
      max: 10,
      connectionTimeoutMillis: 2000,
    });
    const adapter = new PrismaPg(pool);
    super({ adapter });
    this.pool = pool;
    this.expectedMigrations = PrismaService.loadExpectedMigrations(
      config.migrationsDir,
    );
  }

  private static loadExpectedMigrations(migrationsDir: string): string[] {
    if (!fs.existsSync(migrationsDir)) return [];
    return fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter(
        (d) =>
          d.isDirectory() &&
          fs.existsSync(path.join(migrationsDir, d.name, "migration.sql")),
      )
      .map((d) => d.name)
      .sort();
  }

  setDbFaultForTest(fault: boolean): void {
    this.faultInjected = fault;
  }

  async checkHealth(): Promise<DbHealthResult> {
    if (this.faultInjected) {
      return { ok: false, reason: "db_unavailable" };
    }

    try {
      await this.pool.query("SELECT 1");
    } catch {
      return { ok: false, reason: "db_unavailable" };
    }

    try {
      const tableCheck = await this.pool.query<{ reg: string | null }>(
        "SELECT to_regclass('public._prisma_migrations')::text AS reg",
      );
      if (!tableCheck.rows[0]?.reg) {
        return { ok: false, reason: "schema_mismatch" };
      }

      const applied = await this.pool.query<{ migration_name: string }>(
        `SELECT migration_name FROM "_prisma_migrations"
         WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
      );
      const appliedSet = new Set(applied.rows.map((r) => r.migration_name));
      for (const expected of this.expectedMigrations) {
        if (!appliedSet.has(expected)) {
          return { ok: false, reason: "schema_mismatch" };
        }
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: "schema_mismatch" };
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect().catch(() => {});
    await this.pool.end().catch(() => {});
  }
}
