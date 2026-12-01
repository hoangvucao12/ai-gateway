import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Response } from "express";
import { clearSessionCookie } from "../common/cookies";
import type { RoucaRequest } from "../common/request-context.middleware";
import type { AppConfig } from "../config/app-config";
import { JournalPendingError } from "../journal/restriction.service";
import { APP_CONFIG_TOKEN } from "../prisma/prisma.service";
import { isSameOriginRequest, isValidCsrfHeader } from "./session.guard";
import { SessionService } from "./session.service";

@Controller("api/session")
export class SessionController {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Get()
  async getSession(@Req() req: RoucaRequest, @Res() res: Response): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    const owner = await this.sessions.authenticateCookieHeader(req.headers.cookie);
    if (!owner) {
      res.status(401).json({
        code: "authentication_required",
        message: "Owner session required",
        requestId: req.requestId,
      });
      return;
    }
    res.status(200).json({
      ownerId: owner.ownerId,
      tenantId: owner.tenantId,
      csrfToken: owner.csrfToken,
    });
  }

  @Post("revoke-all")
  async revokeSessions(
    @Req() req: RoucaRequest,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    const owner = await this.sessions.authenticateCookieHeader(req.headers.cookie);
    if (!owner) {
      res.status(401).json({
        code: "authentication_required",
        message: "Owner session required",
        requestId: req.requestId,
      });
      return;
    }

    if (
      !isSameOriginRequest(req, this.config) ||
      !isValidCsrfHeader(req, owner)
    ) {
      res.status(403).json({
        code: "csrf_invalid",
        message: "Invalid Origin or CSRF token",
        requestId: req.requestId,
      });
      return;
    }

    try {
      await this.sessions.revokeAllSessions({ tenantId: owner.tenantId });
      clearSessionCookie(res);
      res.status(204).end();
    } catch (err: unknown) {
      if (err instanceof JournalPendingError) {
        res.status(503).json({
          code: "journal_pending",
          message: "Sessions revoked; awaiting durable journal confirmation",
          requestId: req.requestId,
        });
        return;
      }
      res.status(503).json({
        code: "temporarily_unavailable",
        message: "Unable to complete global session revocation",
        requestId: req.requestId,
      });
    }
  }
}
