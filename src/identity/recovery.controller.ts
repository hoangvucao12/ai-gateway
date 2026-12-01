import { Body, Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { Response } from "express";
import { setSessionCookie } from "../common/cookies";
import type { RoucaRequest } from "../common/request-context.middleware";
import type { AppConfig } from "../config/app-config";
import { APP_CONFIG_TOKEN } from "../prisma/prisma.service";
import { HttpDomainError } from "./admission.service";
import { RecoveryService } from "./recovery.service";
import { isSameOriginRequest } from "./session.guard";

function extractClientIp(req: RoucaRequest): string {
  return req.ip ?? req.socket?.remoteAddress ?? "127.0.0.1";
}

@Controller("api/auth/recovery")
export class RecoveryController {
  constructor(
    @Inject(APP_CONFIG_TOKEN) private readonly config: AppConfig,
    @Inject(RecoveryService) private readonly recovery: RecoveryService,
  ) {}

  @Post("request")
  async requestRecovery(
    @Req() req: RoucaRequest,
    @Body() body: { email?: unknown } | undefined,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    if (!isSameOriginRequest(req, this.config)) {
      res.status(403).json({
        code: "csrf_invalid",
        message: "Invalid request origin",
        requestId: req.requestId,
      });
      return;
    }

    const email = typeof body?.email === "string" ? body.email.trim() : "";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({
        code: "invalid_request",
        message: "Valid email is required",
        requestId: req.requestId,
      });
      return;
    }

    try {
      const result = await this.recovery.requestRecovery({
        email,
        ip: extractClientIp(req),
      });
      res.status(202).json(result);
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
        code: "temporarily_unavailable",
        message: "Recovery service unavailable",
        requestId: req.requestId,
      });
    }
  }

  @Post("confirm")
  async confirmRecovery(
    @Req() req: RoucaRequest,
    @Body() body: { proof?: unknown } | undefined,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    if (!isSameOriginRequest(req, this.config)) {
      res.status(403).json({
        code: "csrf_invalid",
        message: "Invalid request origin",
        requestId: req.requestId,
      });
      return;
    }

    const proof = typeof body?.proof === "string" ? body.proof.trim() : "";
    if (!proof) {
      res.status(400).json({
        code: "invalid_recovery_proof",
        message: "Recovery proof is invalid or expired",
        requestId: req.requestId,
      });
      return;
    }

    try {
      const result = await this.recovery.confirmRecovery({ proof });
      setSessionCookie(res, result.rawSessionToken);
      res.status(200).json({ status: "authenticated" });
    } catch (err: unknown) {
      if (err instanceof HttpDomainError) {
        res.status(err.status).json({
          code: err.code,
          message: err.message,
          requestId: req.requestId,
        });
        return;
      }
      res.status(503).json({
        code: "temporarily_unavailable",
        message: "Unable to confirm recovery",
        requestId: req.requestId,
      });
    }
  }
}
