import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import express, { type Express } from "express";
import fs from "node:fs";
import path from "node:path";
import { AppModule } from "./app.module";
import { createSelfSignedLoopbackCert } from "./common/tls";
import { type AppConfig, loadAppConfig } from "./config/app-config";
import { AdmissionService } from "./identity/admission.service";
import { MailSinkService } from "./identity/mail.sink";
import { SessionService } from "./identity/session.service";
import { JournalStore } from "./journal/journal.store";
import { RestrictionService } from "./journal/restriction.service";
import { OutboxRepository } from "./jobs/outbox.repository";
import { RestrictionReconcileService } from "./jobs/restriction-reconcile";
import { OutboxWorker } from "./jobs/worker";
import { PrismaService } from "./prisma/prisma.service";

export interface RoucaAppHandle {
  baseUrl: string;
  config: AppConfig;
  close: () => Promise<void>;
  setDbFaultForTest: (fault: boolean) => void;
  setJournalFaultForTest: (fault: boolean) => void;
  setClockForTest: (fn: () => Date) => void;
  getPrisma: () => PrismaService;
  getRestrictionService: () => RestrictionService;
  getAdmissionService: () => AdmissionService;
  getSessionService: () => SessionService;
  getMailSink: () => MailSinkService;
  getOutboxWorker: () => OutboxWorker;
  runRestoreCheck: () => Promise<{
    ready: boolean;
    reason?: string;
    headSeq?: number;
  }>;
}

export async function createRoucaApp(
  overrides: Partial<AppConfig> & { initializeJournalForTest?: boolean } = {},
): Promise<RoucaAppHandle> {
  const config = loadAppConfig(overrides);
  if (overrides.initializeJournalForTest) new JournalStore(config).initialize();
  const httpsOptions = config.https
    ? createSelfSignedLoopbackCert()
    : undefined;

  const app = await NestFactory.create(AppModule.register(config), {
    logger: false,
    httpsOptions,
  });

  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.disable("x-powered-by");
  if (config.trustedProxy) expressApp.set("trust proxy", config.trustedProxy);

  if (fs.existsSync(config.webDistDir)) {
    expressApp.use(express.static(config.webDistDir));
    expressApp.use((req, res, next) => {
      if (
        req.method !== "GET" ||
        req.path.startsWith("/api") ||
        req.path.startsWith("/health") ||
        req.path.startsWith("/_lab")
      ) {
        next();
        return;
      }
      res.sendFile(path.join(config.webDistDir, "index.html"));
    });
  } else {
    expressApp.get("/", (_req, res) => {
      res
        .status(200)
        .type("html")
        .send("<!doctype html><html><body><h1>Rouca</h1></body></html>");
    });
  }

  await app.listen(config.port, config.host);
  const server = app.getHttpServer();
  const address = server.address();
  const boundPort =
    typeof address === "object" && address !== null
      ? address.port
      : config.port;
  const scheme = config.https ? "https" : "http";
  const baseUrl = `${scheme}://${config.host}:${boundPort}`;
  config.port = boundPort;
  if (!overrides.origin && !process.env.ROUCA_ORIGIN) config.origin = baseUrl;

  const prisma = app.get(PrismaService);
  const journal = app.get(JournalStore);
  const restriction = app.get(RestrictionService);
  const admission = app.get(AdmissionService);
  const sessions = app.get(SessionService);
  const mailSink = app.get(MailSinkService);
  const reconcile = app.get(RestrictionReconcileService);
  const outboxRepo = app.get(OutboxRepository);
  const worker = app.get(OutboxWorker);

  await reconcile.restoreAndVerifyReadiness();

  return {
    baseUrl,
    config,
    setDbFaultForTest: (fault: boolean) => prisma.setDbFaultForTest(fault),
    setJournalFaultForTest: (fault: boolean) => journal.setFaultForTest(fault),
    setClockForTest: (fn: () => Date) => {
      sessions.setClockForTest(fn);
      worker.setClockForTest(fn);
      outboxRepo.setClockForTest(fn);
    },
    getPrisma: () => prisma,
    getRestrictionService: () => restriction,
    getAdmissionService: () => admission,
    getSessionService: () => sessions,
    getMailSink: () => mailSink,
    getOutboxWorker: () => worker,
    runRestoreCheck: () => reconcile.restoreAndVerifyReadiness(),
    close: async () => {
      worker.stopPolling();
      await app.close();
    },
  };
}
