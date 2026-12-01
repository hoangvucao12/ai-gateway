import {
  DynamicModule,
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from "@nestjs/common";
import { ReadinessMiddleware } from "./common/readiness.middleware";
import { RequestContextMiddleware } from "./common/request-context.middleware";
import type { AppConfig } from "./config/app-config";
import { HealthController } from "./health/health.controller";
import { ReadinessService } from "./health/readiness.service";
import { AdmissionService } from "./identity/admission.service";
import { GitHubController } from "./identity/github.controller";
import { MailSinkService } from "./identity/mail.sink";
import { RecoveryController } from "./identity/recovery.controller";
import { RecoveryService } from "./identity/recovery.service";
import { SessionController } from "./identity/session.controller";
import { SessionService } from "./identity/session.service";
import { JournalStore } from "./journal/journal.store";
import { RestrictionService } from "./journal/restriction.service";
import { AdmissionReconcileService } from "./jobs/admission-reconcile";
import { OutboxRepository } from "./jobs/outbox.repository";
import { RecoverySendJobService } from "./jobs/recovery-send";
import { RestrictionReconcileService } from "./jobs/restriction-reconcile";
import { OutboxWorker } from "./jobs/worker";
import { APP_CONFIG_TOKEN, PrismaService } from "./prisma/prisma.service";

@Module({})
export class AppModule implements NestModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        GitHubController,
        SessionController,
        RecoveryController,
      ],
      providers: [
        { provide: APP_CONFIG_TOKEN, useValue: config },
        PrismaService,
        ReadinessService,
        OutboxRepository,
        OutboxWorker,
        JournalStore,
        RestrictionService,
        RestrictionReconcileService,
        SessionService,
        AdmissionService,
        AdmissionReconcileService,
        MailSinkService,
        RecoveryService,
        RecoverySendJobService,
      ],
      exports: [
        APP_CONFIG_TOKEN,
        PrismaService,
        ReadinessService,
        OutboxRepository,
        OutboxWorker,
        JournalStore,
        RestrictionService,
        RestrictionReconcileService,
        SessionService,
        AdmissionService,
        AdmissionReconcileService,
        MailSinkService,
        RecoveryService,
        RecoverySendJobService,
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes("*");
    consumer
      .apply(ReadinessMiddleware)
      .forRoutes({ path: "api/*path", method: RequestMethod.ALL });
  }
}
