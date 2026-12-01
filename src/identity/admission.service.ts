import { Inject, Injectable } from "@nestjs/common";
import crypto from "node:crypto";
import { OAUTH_FLOW_COOKIE_NAME, parseCookieHeader } from "../common/cookies";
import type { AppConfig } from "../config/app-config";
import {
  JournalStore,
  JournalUnavailableError,
  OperationConflictError,
} from "../journal/journal.store";
import { hashIntentPayload } from "../journal/restriction.service";
import { OutboxRepository } from "../jobs/outbox.repository";
import { APP_CONFIG_TOKEN, PrismaService } from "../prisma/prisma.service";
import { SessionService, sha256Hex } from "./session.service";

export class HttpDomainError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extraHeaders?: Record<string, string>,
  ) {
    super(message);
  }
}

interface GitHubUserProfile {
  id: string | number;
  created_at: string;
}

interface GitHubEmailRecord {
  email: string;
  primary: boolean;
  verified: boolean;
}

@Injectable()
export class AdmissionService {
  private barrierForTest: "none" | "after_intent" | "after_head" = "none";
  private readonly mockIdentities = new Map<
    string,
    { user: GitHubUserProfile; emails: GitHubEmailRecord[] }
  >();

  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(JournalStore) private readonly journal: JournalStore,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  setBarrierForTest(barrier: "none" | "after_intent" | "after_head"): void {
    this.barrierForTest = barrier;
  }

  registerMockIdentity(
    code: string,
    user: GitHubUserProfile,
    emails: GitHubEmailRecord[],
  ): void {
    this.mockIdentities.set(code, { user, emails });
  }

  computeGithubHmac(githubId: string): string {
    return crypto
      .createHmac("sha256", this.config.hmacSecret)
      .update(githubId)
      .digest("hex");
  }

  async startGitHubFlow(): Promise<{
    authorizeUrl: string;
    flowSecret: string;
  }> {
    const state = crypto.randomBytes(32).toString("base64url");
    const flowSecret = crypto.randomBytes(32).toString("base64url");
    const codeVerifier = crypto.randomBytes(32).toString("base64url");
    const codeChallenge = crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");

    const now = this.sessions.now();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);

    await this.prisma.oAuthFlow.create({
      data: {
        stateDigest: sha256Hex(state),
        flowCookieDigest: sha256Hex(flowSecret),
        purpose: "github_login",
        codeVerifier,
        expiresAt,
      },
    });

    const effectiveOrigin = this.config.origin;
    const redirectUri = `${effectiveOrigin}/api/auth/github/callback`;
    const authBase =
      this.config.githubMode === "http" && this.config.githubAuthUrl
        ? this.config.githubAuthUrl
        : `${effectiveOrigin}/_lab/github/authorize`;

    const target = new URL(authBase);
    target.searchParams.set(
      "client_id",
      this.config.githubClientId ?? "rouca-lab",
    );
    target.searchParams.set("redirect_uri", redirectUri);
    target.searchParams.set("state", state);
    target.searchParams.set("code_challenge", codeChallenge);
    target.searchParams.set("code_challenge_method", "S256");
    target.searchParams.set("scope", "read:user user:email");

    return { authorizeUrl: target.toString(), flowSecret };
  }

  async finishGitHubFlow(params: {
    state?: string;
    code?: string;
    error?: string;
    cookieHeader?: string;
  }): Promise<{ rawSessionToken: string; tenantId: string; ownerId: string }> {
    const { state, code, error } = params;
    if (!state || Boolean(code) === Boolean(error)) {
      throw new HttpDomainError(
        400,
        "invalid_request",
        "State and exactly one of code or error are required",
      );
    }

    const cookies = parseCookieHeader(params.cookieHeader);
    const flowSecret = cookies[OAUTH_FLOW_COOKIE_NAME];
    if (!flowSecret) {
      throw new HttpDomainError(
        400,
        "invalid_oauth_flow",
        "Missing OAuth flow cookie",
      );
    }

    const stateDigest = sha256Hex(state);
    const cookieDigest = sha256Hex(flowSecret);
    const claimNow = this.sessions.now();

    // One-time atomic claim BEFORE code exchange
    const claimed = await this.prisma.$queryRaw<
      Array<{ id: string; code_verifier: string }>
    >`
      UPDATE oauth_flows
      SET consumed_at = ${claimNow}
      WHERE state_digest = ${stateDigest}
        AND flow_cookie_digest = ${cookieDigest}
        AND purpose = 'github_login'
        AND consumed_at IS NULL
        AND expires_at > ${claimNow}
      RETURNING id, code_verifier
    `;

    if (claimed.length === 0) {
      throw new HttpDomainError(
        400,
        "invalid_oauth_flow",
        "OAuth state is invalid, expired, or already used",
      );
    }

    if (error) {
      throw new HttpDomainError(
        403,
        "access_denied",
        "GitHub authorization denied",
      );
    }

    const codeVerifier = claimed[0].code_verifier;
    const { user, readEmails } = await this.fetchGitHubIdentity(
      code!,
      codeVerifier,
      `${this.config.origin}/api/auth/github/callback`,
    );

    const githubId = String(user.id);
    const githubIdHmac = this.computeGithubHmac(githubId);

    // Check existing tenant or tombstone before checking email/slot
    for (let waitAttempt = 0; waitAttempt < 12; waitAttempt++) {
      const existingTenant = await this.prisma.tenant.findFirst({
        where: { OR: [{ githubId }, { githubIdHmac }] },
      });
      if (existingTenant) {
        if (existingTenant.status !== "active") {
          throw new HttpDomainError(
            403,
            "registration_ineligible",
            "Account is closed and cannot re-register",
          );
        }
        const issued = await this.prisma.$transaction((tx) =>
          this.sessions.issueSessionTx(tx, {
            tenantId: existingTenant.id,
            ownerId: existingTenant.ownerId,
            epoch: existingTenant.sessionEpoch,
          }),
        );
        return {
          rawSessionToken: issued.rawToken,
          tenantId: existingTenant.id,
          ownerId: existingTenant.ownerId,
        };
      }

      const existingSlot = await this.prisma.pilotSlot.findUnique({
        where: { githubIdHmac },
      });
      if (existingSlot?.status === "orphaned_slot") {
        throw new HttpDomainError(
          409,
          "invalid_state",
          "Pilot slot exists without tenant; contact support",
        );
      }
      if (existingSlot?.status === "pending") {
        await new Promise((r) => setTimeout(r, 35));
        continue;
      }
      break;
    }

    // New registration checks: account age > 30 days (strict) and primary+verified email
    const createdMs = Date.parse(user.created_at);
    const now = this.sessions.now();
    if (
      !Number.isFinite(createdMs) ||
      now.getTime() - createdMs <= 30 * 86_400_000
    ) {
      throw new HttpDomainError(
        403,
        "registration_ineligible",
        "GitHub account age must exceed 30 days",
      );
    }

    const primaryVerified = (await readEmails()).find(
      (e) => e.primary && e.verified,
    );
    if (!primaryVerified?.email) {
      throw new HttpDomainError(
        403,
        "registration_ineligible",
        "Primary verified GitHub email is required",
      );
    }

    // Lock PilotControl row, re-check identity/slot/cap, reserve pending slot + intent
    const operationId = `admit_${crypto.randomUUID()}`;
    const payloadHash = hashIntentPayload({
      kind: "pilot_slot",
      githubIdHmac,
    });

    type ReserveResult =
      | {
          kind: "existing_active";
          rawToken: string;
          tenantId: string;
          ownerId: string;
        }
      | { kind: "reserved"; slotId: string; slotNumber: number }
      | { kind: "pending_wait" };

    let reserved: ReserveResult = { kind: "pending_wait" };
    for (let txAttempt = 0; txAttempt < 12; txAttempt++) {
      reserved = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO pilot_control (id, cap, allocated_count, updated_at)
          VALUES ('pilot', ${this.config.pilotCap}, 0, NOW())
          ON CONFLICT (id) DO NOTHING
        `;
        const controls = await tx.$queryRaw<Array<{ id: string; cap: number }>>`
          SELECT id, cap FROM pilot_control WHERE id = 'pilot' FOR UPDATE
        `;
        const cap = controls[0].cap;

        const recheckTenant = await tx.tenant.findFirst({
          where: { OR: [{ githubId }, { githubIdHmac }] },
        });
        if (recheckTenant) {
          if (recheckTenant.status !== "active") {
            throw new HttpDomainError(
              403,
              "registration_ineligible",
              "Account is closed and cannot re-register",
            );
          }
          const issued = await this.sessions.issueSessionTx(tx, {
            tenantId: recheckTenant.id,
            ownerId: recheckTenant.ownerId,
            epoch: recheckTenant.sessionEpoch,
          });
          return {
            kind: "existing_active",
            rawToken: issued.rawToken,
            tenantId: recheckTenant.id,
            ownerId: recheckTenant.ownerId,
          };
        }

        const recheckSlot = await tx.pilotSlot.findUnique({
          where: { githubIdHmac },
        });
        if (recheckSlot) {
          if (recheckSlot.status === "pending") {
            return { kind: "pending_wait" };
          }
          throw new HttpDomainError(
            409,
            "invalid_state",
            "Slot already reserved for this identity",
          );
        }

        const counts = await tx.$queryRaw<
          Array<{ used: bigint; max_slot: number | null }>
        >`
          SELECT
            COUNT(*) FILTER (WHERE status IN ('pending', 'active', 'orphaned_slot')) AS used,
            MAX(slot_number) AS max_slot
          FROM pilot_slots
        `;
        const used = Number(counts[0].used);
        if (used >= cap) {
          throw new HttpDomainError(
            429,
            "pilot_limit",
            "Pilot capacity reached",
            { "X-RateLimit-Source": "rouca" },
          );
        }

        await tx.pilotSlot.deleteMany({
          where: { githubIdHmac, status: "released" },
        });
        const slotNumber = (counts[0].max_slot ?? 0) + 1;
        const slotId = crypto.randomUUID();
        await tx.pilotSlot.create({
          data: {
            id: slotId,
            slotNumber,
            operationId,
            githubIdHmac,
            status: "pending",
          },
        });
        await tx.pilotControl.update({
          where: { id: "pilot" },
          data: { allocatedCount: used + 1 },
        });

        await tx.restrictionIntent.create({
          data: {
            operationId,
            tenantId: null,
            kind: "pilot_slot",
            objectType: "slot",
            objectId: slotId,
            payloadHash,
            minVersion: slotNumber,
            status: "pending",
            metadata: { slotNumber, githubIdHmac },
          },
        });

        await this.outbox.enqueueTx(tx, {
          scopeType: "system",
          tenantId: null,
          jobType: "pilot.admission.reconcile.v1",
          payloadVersion: 1,
          targetType: "slot",
          targetId: slotId,
          expectedVersion: slotNumber,
          dedupKey: `admission:${operationId}`,
          payload: {
            slotId,
            targetId: slotId,
            operationId,
            version: slotNumber,
          },
          availableAt: new Date(now.getTime() + 30_000),
          deadlineAt: new Date(now.getTime() + 15 * 60 * 1000),
          maxAttempts: 5,
        });

        return { kind: "reserved", slotId, slotNumber };
      });

      if (reserved.kind !== "pending_wait") break;
      await new Promise((r) => setTimeout(r, 35));
    }

    if (reserved.kind === "pending_wait") {
      throw new HttpDomainError(
        409,
        "operation_in_progress",
        "Admission already in progress for this identity",
      );
    }

    if (reserved.kind === "existing_active") {
      return {
        rawSessionToken: reserved.rawToken,
        tenantId: reserved.tenantId,
        ownerId: reserved.ownerId,
      };
    }

    if (this.barrierForTest === "after_intent") {
      throw new HttpDomainError(
        503,
        "temporarily_unavailable",
        "Simulated crash after admission intent",
      );
    }

    // Step 2: Publish slot + identity HMAC marker to off-host journal
    let published;
    try {
      published = this.journal.publishMarkerWithRetry({
        operationId,
        payloadHash,
        tenantId: null,
        kind: "pilot_slot",
        objectType: "slot",
        objectId: reserved.slotId,
        minVersion: reserved.slotNumber,
        slotNumber: reserved.slotNumber,
        subjectHmac: githubIdHmac,
      });
    } catch (err: unknown) {
      if (err instanceof OperationConflictError) {
        throw new HttpDomainError(
          409,
          "invalid_state",
          "Admission reservation expired; start again",
        );
      }
      if (err instanceof JournalUnavailableError) {
        throw new HttpDomainError(
          503,
          "journal_pending",
          "Admission marker pending journal confirmation",
        );
      }
      throw err;
    }

    if (this.barrierForTest === "after_head") {
      throw new HttpDomainError(
        503,
        "temporarily_unavailable",
        "Simulated crash after publishing admission head",
      );
    }

    // Step 3: Finalize Tenant/Owner, PilotSlot, Intent, Outbox, and issue 24h Session
    const finalized = await this.prisma.$transaction(async (tx) => {
      const tenantId = crypto.randomUUID();
      const ownerId = crypto.randomUUID();
      await tx.tenant.create({
        data: {
          id: tenantId,
          ownerId,
          githubId,
          githubIdHmac,
          recoveryEmail: primaryVerified.email,
          emailVerifiedAt: now,
          githubCreatedAt: new Date(createdMs),
          status: "active",
          sessionEpoch: 1,
        },
      });
      await tx.pilotSlot.update({
        where: { id: reserved.slotId },
        data: {
          status: "active",
          tenantId,
          journalSeq: published.record.seq,
          journalHash: published.record.hash,
        },
      });
      await tx.restrictionIntent.update({
        where: { operationId },
        data: {
          tenantId,
          status: "completed",
          journalSeq: published.record.seq,
          journalHash: published.record.hash,
        },
      });
      await tx.$executeRaw`
        UPDATE outbox_jobs
        SET status = 'done',
            completed_at = NOW(),
            lease_owner = NULL,
            lease_expires_at = NULL,
            updated_at = NOW()
        WHERE dedup_key = ${`admission:${operationId}`}
          AND status IN ('pending', 'leased')
      `;
      const issued = await this.sessions.issueSessionTx(tx, {
        tenantId,
        ownerId,
        epoch: 1,
      });
      return { rawToken: issued.rawToken, tenantId, ownerId };
    });

    return {
      rawSessionToken: finalized.rawToken,
      tenantId: finalized.tenantId,
      ownerId: finalized.ownerId,
    };
  }

  private async fetchGitHubIdentity(
    code: string,
    codeVerifier: string,
    redirectUri: string,
  ): Promise<{
    user: GitHubUserProfile;
    readEmails: () => Promise<GitHubEmailRecord[]>;
  }> {
    if (this.config.githubMode === "mock") {
      const registered = this.mockIdentities.get(code);
      if (registered)
        return {
          user: registered.user,
          readEmails: async () => registered.emails,
        };
      if (code === "lab_demo_owner") {
        return {
          user: {
            id: 777001,
            created_at: new Date(Date.now() - 90 * 86_400_000).toISOString(),
          },
          readEmails: async () => [
            {
              email: "owner-lab@example.test",
              primary: true,
              verified: true,
            },
          ],
        };
      }
      throw new HttpDomainError(
        502,
        "upstream_error",
        "Mock GitHub code rejected",
      );
    }

    const tokenUrl = this.config.githubTokenUrl;
    const apiUrl = this.config.githubApiUrl;
    if (!tokenUrl || !apiUrl) {
      throw new HttpDomainError(
        503,
        "temporarily_unavailable",
        "GitHub OAuth not configured",
      );
    }

    const tokenRes = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: this.config.githubClientId ?? "",
        client_secret: this.config.githubClientSecret ?? "",
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      throw new HttpDomainError(
        502,
        "upstream_error",
        "GitHub token exchange failed",
      );
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      throw new HttpDomainError(
        502,
        "upstream_error",
        "GitHub access token missing",
      );
    }

    const authHeaders = {
      authorization: `Bearer ${tokenJson.access_token}`,
      accept: "application/vnd.github+json",
    };
    const userRes = await fetch(`${apiUrl}/user`, { headers: authHeaders });
    if (!userRes.ok) {
      throw new HttpDomainError(
        502,
        "upstream_error",
        "GitHub profile fetch failed",
      );
    }

    const user = (await userRes.json()) as GitHubUserProfile;
    return {
      user,
      readEmails: async () => {
        const response = await fetch(`${apiUrl}/user/emails`, {
          headers: authHeaders,
        });
        if (!response.ok) {
          throw new HttpDomainError(
            502,
            "upstream_error",
            "GitHub email fetch failed",
          );
        }
        return (await response.json()) as GitHubEmailRecord[];
      },
    };
  }
}
