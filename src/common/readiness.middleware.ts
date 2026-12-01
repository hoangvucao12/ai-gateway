import { Inject, Injectable, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Response } from "express";
import { ReadinessService } from "../health/readiness.service";
import type { RoucaRequest } from "./request-context.middleware";

@Injectable()
export class ReadinessMiddleware implements NestMiddleware {
  constructor(
    @Inject(ReadinessService) private readonly readiness: ReadinessService,
  ) {}

  async use(req: RoucaRequest, res: Response, next: NextFunction): Promise<void> {
    const state = await this.readiness.evaluate();
    if (!state.ready) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Readiness-Reason", state.reason);
      res.status(503).json({
        code: "temporarily_unavailable",
        message: "Service is not ready",
        requestId: req.requestId,
      });
      return;
    }
    next();
  }
}
