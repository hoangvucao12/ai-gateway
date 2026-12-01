import type { Response } from "express";

export const SESSION_COOKIE_NAME = "__Host-rouca_session";
export const OAUTH_FLOW_COOKIE_NAME = "__Host-rouca_oauth_flow";

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name) out[name] = decodeURIComponent(val);
  }
  return out;
}

export function setSessionCookie(res: Response, rawToken: string): void {
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Secure`,
  );
}

export function clearSessionCookie(res: Response): void {
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`,
  );
}

export function setOAuthFlowCookie(res: Response, flowSecret: string): void {
  res.append(
    "Set-Cookie",
    `${OAUTH_FLOW_COOKIE_NAME}=${encodeURIComponent(flowSecret)}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=600`,
  );
}

export function clearOAuthFlowCookie(res: Response): void {
  res.append(
    "Set-Cookie",
    `${OAUTH_FLOW_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`,
  );
}
