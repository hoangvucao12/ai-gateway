import path from "node:path";

export interface AppConfig {
  databaseUrl: string;
  host: string;
  port: number;
  https: boolean;
  origin: string;
  trustedProxy?: string;
  journalDir: string;
  hmacSecret: string;
  pilotCap: number;
  githubMode: "mock" | "http";
  githubAuthUrl?: string;
  githubTokenUrl?: string;
  githubApiUrl?: string;
  githubClientId?: string;
  githubClientSecret?: string;
  mailMode: "mock";
  startWorker: boolean;
  migrationsDir: string;
  webDistDir: string;
  sessionTtlMs: number;
  recoveryProofTtlMs: number;
}

export function loadAppConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const host = overrides.host ?? process.env.ROUCA_HOST ?? "127.0.0.1";
  const port =
    overrides.port ??
    (process.env.ROUCA_PORT ? Number(process.env.ROUCA_PORT) : 3000);
  const https =
    overrides.https ?? (process.env.ROUCA_HTTPS ?? "true") === "true";
  const scheme = https ? "https" : "http";
  const origin =
    overrides.origin ??
    process.env.ROUCA_ORIGIN ??
    `${scheme}://${host}:${port}`;

  return {
    databaseUrl:
      overrides.databaseUrl ??
      process.env.DATABASE_URL ??
      "postgresql://rouca:rouca_local_only@127.0.0.1:55432/rouca_dev?schema=public",
    host,
    port,
    https,
    origin,
    trustedProxy:
      overrides.trustedProxy ?? (process.env.ROUCA_TRUSTED_PROXY || undefined),
    journalDir:
      overrides.journalDir ??
      process.env.ROUCA_JOURNAL_DIR ??
      path.join(process.cwd(), ".tmp", "journal"),
    hmacSecret:
      overrides.hmacSecret ??
      process.env.ROUCA_LAB_HMAC_SECRET ??
      "lab_only_hmac_secret_do_not_use_in_prod",
    pilotCap:
      overrides.pilotCap ??
      (process.env.ROUCA_PILOT_CAP ? Number(process.env.ROUCA_PILOT_CAP) : 30),
    githubMode:
      overrides.githubMode ??
      (process.env.ROUCA_GITHUB_MODE === "http" ? "http" : "mock"),
    githubAuthUrl: overrides.githubAuthUrl ?? process.env.ROUCA_GITHUB_AUTH_URL,
    githubTokenUrl:
      overrides.githubTokenUrl ?? process.env.ROUCA_GITHUB_TOKEN_URL,
    githubApiUrl: overrides.githubApiUrl ?? process.env.ROUCA_GITHUB_API_URL,
    githubClientId:
      overrides.githubClientId ??
      process.env.ROUCA_GITHUB_CLIENT_ID ??
      "rouca-lab-client",
    githubClientSecret:
      overrides.githubClientSecret ??
      process.env.ROUCA_GITHUB_CLIENT_SECRET ??
      "rouca-lab-secret",
    mailMode: "mock",
    startWorker: overrides.startWorker ?? true,
    migrationsDir:
      overrides.migrationsDir ??
      path.join(process.cwd(), "prisma", "migrations"),
    webDistDir: overrides.webDistDir ?? path.join(process.cwd(), "web", "dist"),
    sessionTtlMs: overrides.sessionTtlMs ?? 24 * 60 * 60 * 1000,
    recoveryProofTtlMs: overrides.recoveryProofTtlMs ?? 15 * 60 * 1000,
  };
}
