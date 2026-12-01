import { Injectable } from "@nestjs/common";

export class AmbiguousMailDeliveryError extends Error {
  constructor() {
    super("Mail provider delivery result ambiguous");
  }
}

export interface SentRecoveryMail {
  to: string;
  url: string;
  idempotencyKey: string;
  sentAt: Date;
}

@Injectable()
export class MailSinkService {
  private readonly sent: SentRecoveryMail[] = [];
  private readonly byKey = new Map<string, SentRecoveryMail>();
  private readonly attemptsByAddress = new Map<string, number>();
  private ambiguousFault = false;

  setAmbiguousFaultForTest(fault: boolean): void {
    this.ambiguousFault = fault;
  }

  async sendRecoveryLink(params: {
    to: string;
    url: string;
    idempotencyKey: string;
    sentAt: Date;
  }): Promise<void> {
    const normalizedTo = params.to.trim().toLowerCase();
    this.attemptsByAddress.set(
      normalizedTo,
      (this.attemptsByAddress.get(normalizedTo) ?? 0) + 1,
    );

    if (this.ambiguousFault) {
      throw new AmbiguousMailDeliveryError();
    }

    if (this.byKey.has(params.idempotencyKey)) {
      return;
    }

    const entry: SentRecoveryMail = {
      to: normalizedTo,
      url: params.url,
      idempotencyKey: params.idempotencyKey,
      sentAt: params.sentAt,
    };
    this.byKey.set(params.idempotencyKey, entry);
    this.sent.push(entry);
  }

  getMessages(email: string): SentRecoveryMail[] {
    const normalized = email.trim().toLowerCase();
    return this.sent.filter((m) => m.to === normalized);
  }

  getCount(email: string): number {
    return this.getMessages(email).length;
  }

  getSendAttempts(email: string): number {
    return this.attemptsByAddress.get(email.trim().toLowerCase()) ?? 0;
  }
}
