import crypto from "node:crypto";
import type { Request } from "express";
import type { AppConfig } from "../config/app-config";
import type { AuthenticatedOwner } from "./session.service";

export function isSameOriginRequest(req: Request, config: AppConfig): boolean {
  const originHeader = req.headers.origin;
  if (typeof originHeader !== "string" || !originHeader) {
    return false;
  }
  return originHeader === config.origin;
}

export function isValidCsrfHeader(
  req: Request,
  owner: AuthenticatedOwner,
): boolean {
  const token = req.headers["x-csrf-token"];
  if (typeof token !== "string" || !token) return false;
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(owner.csrfToken, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
