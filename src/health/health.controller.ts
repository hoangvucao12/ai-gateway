import { Controller, Get, Inject, Res } from "@nestjs/common";
import type { Response } from "express";
import { ReadinessService } from "./readiness.service";

@Controller("health")
export class HealthController {
  constructor(
    @Inject(ReadinessService) private readonly readiness: ReadinessService,
  ) {}

  @Get("live")
  live(@Res() res: Response): void {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ status: "live" });
  }

  @Get("ready")
  async ready(@Res() res: Response): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    const state = await this.readiness.evaluate();
    if (state.ready) {
      res.status(200).json({ status: "ready" });
      return;
    }
    res.setHeader("X-Readiness-Reason", state.reason);
    res.status(503).json({ status: "not_ready" });
  }
}
