import { Inject, Injectable } from "@nestjs/common";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { APP_CONFIG_TOKEN } from "../prisma/prisma.service";

export type JournalMarkerKind =
  | "policy_floor"
  | "session_revoke"
  | "pilot_slot"
  | "pilot_slot_cancelled"
  | "tenant_close";

export interface JournalMarkerInput {
  operationId: string;
  payloadHash: string;
  tenantId: string | null;
  kind: JournalMarkerKind;
  objectType: string;
  objectId: string;
  minVersion: number;
  slotNumber?: number;
  subjectHmac?: string;
}

export interface JournalObjectRecord extends JournalMarkerInput {
  seq: number;
  prevHash: string;
  hash: string;
}

export interface JournalHead {
  seq: number;
  hash: string;
  version: number;
}

export class HeadCasConflictError extends Error {
  constructor(expectedVersion: number, actualVersion: number) {
    super(
      `Head CAS conflict: expected v${expectedVersion}, got v${actualVersion}`,
    );
  }
}

export class OperationConflictError extends Error {
  constructor(operationId: string) {
    super(`Operation ${operationId} conflict with different payload`);
  }
}

export class JournalUnavailableError extends Error {
  constructor(public readonly reason: string) {
    super(`Journal unavailable: ${reason}`);
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

@Injectable()
export class JournalStore {
  private readonly dir: string;
  private readonly objectsDir: string;
  private readonly headPath: string;
  private readonly publicationsDir: string;
  private faultInjected = false;

  constructor(
    @Inject(APP_CONFIG_TOKEN) configOrDir: string | { journalDir: string },
  ) {
    this.dir =
      typeof configOrDir === "string" ? configOrDir : configOrDir.journalDir;
    this.objectsDir = path.join(this.dir, "objects");
    this.headPath = path.join(this.dir, "head.json");
    this.publicationsDir = path.join(this.dir, "heads");
  }

  initialize(): void {
    fs.mkdirSync(this.dir, { recursive: true });
    if (fs.readdirSync(this.dir).length !== 0) {
      throw new JournalUnavailableError("journal_directory_not_empty");
    }
    fs.mkdirSync(this.objectsDir);
    fs.mkdirSync(this.publicationsDir);
    this.writeExclusive(this.headPath, { seq: 0, hash: "GENESIS", version: 1 });
  }

  private writeExclusive(target: string, value: object): void {
    const temporary = path.join(
      path.dirname(target),
      `.tmp-${crypto.randomUUID()}`,
    );
    try {
      fs.writeFileSync(temporary, JSON.stringify(value), {
        flag: "wx",
        flush: true,
      });
      fs.linkSync(temporary, target);
      this.flushDirectory(path.dirname(target));
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw error;
      throw new JournalUnavailableError("journal_write_failed");
    } finally {
      try {
        fs.rmSync(temporary, { force: true });
      } catch {
        /* Temporary files are ignored by replay. */
      }
    }
  }

  private flushDirectory(directory: string): void {
    // Node cannot open directory handles for fsync on Windows.
    if (process.platform === "win32") return;
    try {
      const fd = fs.openSync(directory, "r");
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      throw new JournalUnavailableError("journal_flush_failed");
    }
  }

  setFaultForTest(fault: boolean): void {
    this.faultInjected = fault;
  }

  readHead(): JournalHead | null {
    if (this.faultInjected) {
      throw new JournalUnavailableError("journal_io_fault");
    }
    if (!fs.existsSync(this.headPath) || !fs.existsSync(this.objectsDir))
      return null;
    let head = this.readHeadFile(this.headPath);
    if (!fs.existsSync(this.publicationsDir)) return head;
    const versions = fs
      .readdirSync(this.publicationsDir)
      .filter((name) => /^\d+\.json$/.test(name))
      .map((name) => Number(path.basename(name, ".json")))
      .sort((a, b) => a - b);
    for (const version of versions) {
      if (version !== head.version + 1)
        throw new JournalUnavailableError("missing_head_version");
      head = this.readHeadFile(
        path.join(this.publicationsDir, `${version}.json`),
      );
      if (head.version !== version)
        throw new JournalUnavailableError("invalid_head_version");
    }
    return head;
  }

  private readHeadFile(file: string): JournalHead {
    const head = JSON.parse(
      fs.readFileSync(file, "utf8"),
    ) as JournalHead | null;
    if (
      !head ||
      !Number.isSafeInteger(head.seq) ||
      head.seq < 0 ||
      !Number.isSafeInteger(head.version) ||
      head.version !== head.seq + 1 ||
      typeof head.hash !== "string"
    ) {
      throw new JournalUnavailableError("invalid_head");
    }
    return head;
  }

  readObject(hash: string): JournalObjectRecord | null {
    if (this.faultInjected) {
      throw new JournalUnavailableError("journal_io_fault");
    }
    if (!/^[0-9a-f]{64}$/.test(hash)) return null;
    const p = path.join(this.objectsDir, `${hash}.json`);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, "utf8")) as JournalObjectRecord;
  }

  verifyChain():
    | { ok: true; head: JournalHead; markers: JournalObjectRecord[] }
    | { ok: false; reason: string; markers: [] } {
    if (this.faultInjected) {
      return { ok: false, reason: "journal_io_fault", markers: [] };
    }
    try {
      return this.readChain();
    } catch (error: unknown) {
      return {
        ok: false,
        reason:
          error instanceof JournalUnavailableError
            ? error.reason
            : "invalid_or_unreadable_journal",
        markers: [],
      };
    }
  }

  private readChain():
    | { ok: true; head: JournalHead; markers: JournalObjectRecord[] }
    | { ok: false; reason: string; markers: [] } {
    const head = this.readHead();
    if (!head) return { ok: false, reason: "missing_head", markers: [] };
    const markers: JournalObjectRecord[] = [];
    let expectedHash = head.hash;
    for (let s = head.seq; s > 0; s--) {
      const rec = this.readObject(expectedHash);
      if (!rec) {
        return { ok: false, reason: `missing_object_seq_${s}`, markers: [] };
      }
      const { hash, ...body } = rec;
      if (
        rec.seq !== s ||
        hash !== expectedHash ||
        sha256Hex(JSON.stringify(body)) !== hash
      ) {
        return { ok: false, reason: `hash_mismatch_seq_${s}`, markers: [] };
      }
      expectedHash = rec.prevHash;
      markers.push(rec);
    }

    if (expectedHash !== "GENESIS") {
      return { ok: false, reason: "corrupt_genesis_head", markers: [] };
    }

    return { ok: true, head, markers: markers.reverse() };
  }

  findPublishedByOperationId(
    operationId: string,
  ): JournalObjectRecord | undefined {
    const chain = this.verifyChain();
    if (!chain.ok) {
      throw new JournalUnavailableError(chain.reason);
    }
    return chain.markers.find((m) => m.operationId === operationId);
  }

  putObject(
    seq: number,
    prevHash: string,
    marker: JournalMarkerInput,
  ): JournalObjectRecord {
    if (this.faultInjected) {
      throw new JournalUnavailableError("journal_io_fault");
    }
    const payload = { seq, prevHash, ...marker };
    const hash = sha256Hex(JSON.stringify(payload));
    const record: JournalObjectRecord = { ...payload, hash };
    const p = path.join(this.objectsDir, `${hash}.json`);
    try {
      this.writeExclusive(p, record);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      assert.deepEqual(
        this.readObject(hash),
        record,
        "Existing marker object must match content",
      );
      this.flushDirectory(this.objectsDir);
    }
    return record;
  }

  publishHead(
    expectedVersion: number,
    newSeq: number,
    newHash: string,
  ): JournalHead {
    if (this.faultInjected) {
      throw new JournalUnavailableError("journal_io_fault");
    }
    const cur = this.readHead();
    if (!cur) throw new JournalUnavailableError("missing_head");
    if (cur.version !== expectedVersion) {
      throw new HeadCasConflictError(expectedVersion, cur.version);
    }
    const candidate = this.readObject(newHash);
    if (
      newSeq !== cur.seq + 1 ||
      candidate?.seq !== newSeq ||
      candidate.prevHash !== cur.hash
    ) {
      throw new JournalUnavailableError("invalid_head_successor");
    }
    const next: JournalHead = {
      seq: newSeq,
      hash: newHash,
      version: cur.version + 1,
    };
    try {
      fs.mkdirSync(this.publicationsDir, { recursive: true });
      this.flushDirectory(this.dir);
      this.writeExclusive(
        path.join(this.publicationsDir, `${next.version}.json`),
        next,
      );
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new HeadCasConflictError(expectedVersion, next.version);
      }
      if (error instanceof JournalUnavailableError) throw error;
      throw new JournalUnavailableError("journal_write_failed");
    }
    return next;
  }

  private publicationsDirIfPresent(): string {
    return fs.existsSync(this.publicationsDir)
      ? this.publicationsDir
      : this.dir;
  }

  publishMarkerWithRetry(
    marker: JournalMarkerInput,
    options?: {
      maxRetries?: number;
      crashBarrier?: "after_object" | "after_head" | "none";
    },
  ): { record: JournalObjectRecord; head: JournalHead; reused: boolean } {
    const maxRetries = options?.maxRetries ?? 8;
    const crashBarrier = options?.crashBarrier ?? "none";

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const chain = this.verifyChain();
      if (!chain.ok) {
        throw new JournalUnavailableError(chain.reason);
      }

      const existing = chain.markers.find(
        (m) => m.operationId === marker.operationId,
      );
      if (existing) {
        if (existing.payloadHash !== marker.payloadHash) {
          throw new OperationConflictError(marker.operationId);
        }
        this.flushDirectory(this.publicationsDirIfPresent());
        return { record: existing, head: chain.head, reused: true };
      }

      const head = chain.head;
      const nextSeq = head.seq + 1;
      const obj = this.putObject(nextSeq, head.hash, marker);
      if (crashBarrier === "after_object") {
        throw new Error("CRASH_BARRIER:after_object");
      }

      try {
        const nextHead = this.publishHead(head.version, nextSeq, obj.hash);
        if (crashBarrier === "after_head") {
          throw new Error("CRASH_BARRIER:after_head");
        }
        return { record: obj, head: nextHead, reused: false };
      } catch (err: unknown) {
        if (err instanceof HeadCasConflictError && attempt < maxRetries) {
          continue;
        }
        throw err;
      }
    }

    throw new JournalUnavailableError("head_cas_retries_exhausted");
  }
}
