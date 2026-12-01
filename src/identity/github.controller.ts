import { Controller, Get, Inject, Query, Req, Res } from "@nestjs/common";
import type { Response } from "express";
import {
  clearOAuthFlowCookie,
  setOAuthFlowCookie,
  setSessionCookie,
} from "../common/cookies";
import type { RoucaRequest } from "../common/request-context.middleware";
import type { AppConfig } from "../config/app-config";
import { JournalPendingError } from "../journal/restriction.service";
import { APP_CONFIG_TOKEN } from "../prisma/prisma.service";
import { AdmissionService, HttpDomainError } from "./admission.service";

@Controller()
export class GitHubController {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(AdmissionService) private readonly admission: AdmissionService,
  ) {}

  @Get("api/auth/github/start")
  async startGitHub(@Res() res: Response): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    const { authorizeUrl, flowSecret } = await this.admission.startGitHubFlow();
    setOAuthFlowCookie(res, flowSecret);
    res.redirect(302, authorizeUrl);
  }

  @Get("api/auth/github/callback")
  async finishGitHub(
    @Req() req: RoucaRequest,
    @Query("state") state: string | undefined,
    @Query("code") code: string | undefined,
    @Query("error") error: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader("Cache-Control", "no-store");

    try {
      const result = await this.admission.finishGitHubFlow({
        state,
        code,
        error,
        cookieHeader: req.headers.cookie,
      });
      clearOAuthFlowCookie(res);
      setSessionCookie(res, result.rawSessionToken);
      res.redirect(303, "/");
    } catch (err: unknown) {
      if (err instanceof HttpDomainError) {
        if (err.extraHeaders) {
          for (const [k, v] of Object.entries(err.extraHeaders)) {
            res.setHeader(k, v);
          }
        }
        res.status(err.status).json({
          code: err.code,
          message: err.message,
          requestId: req.requestId,
        });
        return;
      }
      res.status(503).json({
        code:
          err instanceof JournalPendingError
            ? "journal_pending"
            : "temporarily_unavailable",
        message: "GitHub callback processing unavailable",
        requestId: req.requestId,
      });
    }
  }

  @Get("_lab/github/authorize")
  labAuthorize(
    @Query("redirect_uri") redirectUri: string | undefined,
    @Query("state") state: string | undefined,
    @Res() res: Response,
  ): void {
    if (this.config.githubMode !== "mock" || !redirectUri || !state) {
      res.status(404).end();
      return;
    }
    const target = new URL("/api/auth/github/callback", this.config.origin);
    if (redirectUri !== target.toString()) {
      res.status(400).end();
      return;
    }
    target.searchParams.set("code", "lab_demo_owner");
    target.searchParams.set("state", state);
    res.setHeader("Cache-Control", "no-store");
    res.redirect(302, target.toString());
  }
}
