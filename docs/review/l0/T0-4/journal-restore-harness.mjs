#!/usr/bin/env node
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * T0-4 Deterministic Journal & Host-Loss Restore Harness
 * Tests 3 crash barriers (post-intent, post-object/pre-head, post-head/pre-response)
 * + broken-chain/missing-head readiness gate on an off-host append-only journal.
 */

function sha256(str) {
  return crypto.createHash("sha256").update(str).digest("hex");
}

// ---------------------------------------------------------------------------
// Off-Host Append-Only Journal Store (simulates S3 Versioning + Conditional Put)
// ---------------------------------------------------------------------------
class OffHostJournalStore {
  constructor(dir) {
    this.dir = dir;
    this.objectsDir = path.join(dir, "objects");
    this.headPath = path.join(dir, "head.json");
    if (!fs.existsSync(this.objectsDir)) {
      fs.mkdirSync(this.objectsDir, { recursive: true });
      this._writeHeadUnchecked({ seq: 0, hash: "GENESIS", version: 1 });
    }
  }

  _writeHeadUnchecked(head) {
    fs.writeFileSync(this.headPath, JSON.stringify(head, null, 2));
  }

  readHead() {
    if (!fs.existsSync(this.headPath)) return null;
    return JSON.parse(fs.readFileSync(this.headPath, "utf8"));
  }

  readObject(hash) {
    if (!/^[0-9a-f]{64}$/.test(hash)) return null;
    const p = path.join(this.objectsDir, `${hash}.json`);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, "utf8"));
  }

  findPublishedByOperationId(operationId) {
    const chain = this.verifyChain();
    if (!chain.ok) throw new Error(`Journal unavailable: ${chain.reason}`);
    return chain.markers.find((marker) => marker.operationId === operationId);
  }

  // Content-addressing lets a new operation publish even when an orphan used the same sequence.
  putObject(seq, prevHash, marker) {
    const payload = { seq, prevHash, ...marker };
    const hash = sha256(JSON.stringify(payload));
    const record = { ...payload, hash };
    const p = path.join(this.objectsDir, `${hash}.json`);
    try {
      fs.writeFileSync(p, JSON.stringify(record, null, 2), { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      assert.deepEqual(
        this.readObject(hash),
        record,
        "Existing marker must match content",
      );
    }
    return record;
  }

  // Step 2 of off-host write: CAS update head (If-Match expectedHeadVersion)
  publishHead(expectedVersion, newSeq, newHash) {
    const cur = this.readHead();
    if (!cur) throw new Error("Head missing");
    if (cur.version !== expectedVersion) {
      throw new Error(
        `Head CAS conflict: expected v${expectedVersion}, got v${cur.version}`,
      );
    }
    const next = { seq: newSeq, hash: newHash, version: cur.version + 1 };
    this._writeHeadUnchecked(next);
    return next;
  }

  // Verify contiguous chain from seq=1..head.seq
  verifyChain() {
    const head = this.readHead();
    if (!head) return { ok: false, reason: "missing_head", markers: [] };
    if (!Number.isSafeInteger(head.seq) || head.seq < 0) {
      return { ok: false, reason: "invalid_head_sequence", markers: [] };
    }
    const markers = [];
    let expectedHash = head.hash;
    for (let s = head.seq; s > 0; s--) {
      const rec = this.readObject(expectedHash);
      if (!rec)
        return { ok: false, reason: `missing_object_seq_${s}`, markers: [] };
      const { hash, ...body } = rec;
      if (
        rec.seq !== s ||
        hash !== expectedHash ||
        sha256(JSON.stringify(body)) !== hash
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
}

// ---------------------------------------------------------------------------
// Snapshot & Host State Simulation
// ---------------------------------------------------------------------------
function createInitialSnapshot() {
  return {
    snapshotId: "snap_S0",
    keys: {
      "A:K": {
        tenantId: "A",
        keyId: "K",
        status: "active",
        policyVersion: 1,
        grants: ["grant_1", "grant_2"],
        floor: 0,
      },
      "B:KB": {
        tenantId: "B",
        keyId: "KB",
        status: "active",
        policyVersion: 1,
        grants: ["grant_B"],
        floor: 0,
      },
    },
    intents: {}, // operationId -> intent
  };
}

class GatewayHost {
  constructor(dbState, journal) {
    this.db = structuredClone(dbState);
    this.journal = journal;
    this.readiness = false;
    this.egressEnabled = false;
    this.mockDispatches = {
      "A:K:grant_1": 0,
      "A:K:grant_2": 0,
      "B:KB:grant_B": 0,
    };
  }

  // Restore procedure (ADR-09 / R02 / R17): isolated, egress off until chain verified & replayed
  restoreAndVerifyReadiness() {
    this.readiness = false;
    this.egressEnabled = false;
    const verification = this.journal.verifyChain();
    if (!verification.ok) {
      return { ready: false, reason: verification.reason };
    }

    // Compute max floor per (tenantId, objectType, objectId) from verified published markers
    const maxFloors = new Map();
    for (const m of verification.markers) {
      const scope = `${m.tenantId}:${m.objectType}:${m.objectId}`;
      const prev = maxFloors.get(scope) ?? 0;
      if (m.minPolicyVersion > prev) maxFloors.set(scope, m.minPolicyVersion);
      // Mark intent reconciled if present
      this.db.intents[m.operationId] = {
        operationId: m.operationId,
        tenantId: m.tenantId,
        objectId: m.objectId,
        minPolicyVersion: m.minPolicyVersion,
        status: "applied_from_journal",
      };
    }

    for (const key of Object.values(this.db.keys)) {
      const floor = maxFloors.get(`${key.tenantId}:key:${key.keyId}`) ?? 0;
      key.floor = Math.max(key.floor, floor);
      if (key.policyVersion < key.floor) {
        key.status = "review_required";
      }
    }

    this.readiness = true;
    this.egressEnabled = true;
    return {
      ready: true,
      headSeq: verification.head.seq,
      appliedMarkers: verification.markers.length,
    };
  }

  // Mutation: drop grant_2 from A:K with deterministic crash barrier
  reduceGrant(tenantId, keyId, dropGrant, operationId, barrier = "none") {
    const key = this.db.keys[`${tenantId}:${keyId}`];
    assert(key, "key must exist");

    // Idempotent check against already-published journal marker / intent
    const published = this.journal.findPublishedByOperationId(operationId);
    if (published) {
      // Already published in journal (e.g. retry after Barrier 3 crash)
      key.floor = Math.max(key.floor, published.minPolicyVersion);
      if (key.policyVersion < key.floor) key.status = "review_required";
      return {
        clientAck: true,
        floor: key.floor,
        keyStatus: key.status,
        reusedOperationId: true,
        headSeq: this.journal.readHead().seq,
      };
    }

    // Determine target version/floor (always max(current, floor) + 1)
    const targetVersion = Math.max(key.policyVersion, key.floor) + 1;

    // Step 1: Persist durable DB intent (within DB)
    this.db.intents[operationId] = {
      operationId,
      tenantId,
      objectId: keyId,
      minPolicyVersion: targetVersion,
      status: "pending",
    };
    if (barrier === "after_intent") {
      throw new Error("CRASH_BARRIER:after_intent");
    }

    // Step 2: Write immutable marker object to off-host journal
    const head = this.journal.readHead();
    const nextSeq = head.seq + 1;
    const obj = this.journal.putObject(nextSeq, head.hash, {
      operationId,
      tenantId,
      objectType: "key",
      objectId: keyId,
      minPolicyVersion: targetVersion,
    });
    if (barrier === "after_object") {
      throw new Error("CRASH_BARRIER:after_object");
    }

    // Step 3: Publish head via CAS
    this.journal.publishHead(head.version, nextSeq, obj.hash);
    if (barrier === "after_head") {
      throw new Error("CRASH_BARRIER:after_head");
    }

    // Step 4: Finalize DB policy version & return client success
    key.grants = key.grants.filter((g) => g !== dropGrant);
    key.policyVersion = targetVersion;
    key.floor = Math.max(key.floor, targetVersion);
    this.db.intents[operationId].status = "completed";

    return {
      clientAck: true,
      floor: key.floor,
      keyStatus: key.status,
      reusedOperationId: false,
      headSeq: nextSeq,
    };
  }

  tryDispatch(tenantId, keyId, grantId) {
    if (!this.readiness || !this.egressEnabled) {
      return { allowed: false, reason: "not_ready" };
    }
    const key = this.db.keys[`${tenantId}:${keyId}`];
    if (!key || key.status !== "active") {
      return { allowed: false, reason: `key_${key?.status || "missing"}` };
    }
    if (!key.grants.includes(grantId)) {
      return { allowed: false, reason: "grant_denied" };
    }
    const counterKey = `${tenantId}:${keyId}:${grantId}`;
    this.mockDispatches[counterKey] =
      (this.mockDispatches[counterKey] ?? 0) + 1;
    return { allowed: true };
  }
}

// ---------------------------------------------------------------------------
// Execute all 4 T0-4 Scenarios on Isolated Temp Journal Directories
// ---------------------------------------------------------------------------
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-t04-"));
const snapshotS = createInitialSnapshot();
const opId = "op_reduce_A_K_001";
const summary = [];

try {
  // Scenario 1: Crash after DB intent, before off-host object write
  {
    const journal = new OffHostJournalStore(path.join(scratch, "s1"));
    const host1 = new GatewayHost(snapshotS, journal);
    let clientSawError = false;
    try {
      host1.reduceGrant("A", "K", "grant_2", opId, "after_intent");
    } catch (e) {
      clientSawError = e.message === "CRASH_BARRIER:after_intent";
    }
    assert.equal(clientSawError, true);

    // Restore from old snapshot S on new host
    const host2 = new GatewayHost(snapshotS, journal);
    const restoreRes = host2.restoreAndVerifyReadiness();
    assert.equal(restoreRes.ready, true);
    assert.equal(restoreRes.headSeq, 0);
    assert.equal(host2.db.keys["A:K"].status, "active");
    assert.equal(host2.db.keys["A:K"].floor, 0);

    // Retry same operationId -> completes once at floor 2
    const retryRes = host2.reduceGrant("A", "K", "grant_2", opId, "none");
    assert.equal(retryRes.clientAck, true);
    assert.equal(retryRes.floor, 2);
    assert.equal(host2.tryDispatch("A", "K", "grant_2").allowed, false);
    assert.equal(host2.tryDispatch("A", "K", "grant_1").allowed, true);
    assert.equal(host2.tryDispatch("B", "KB", "grant_B").allowed, true);
    summary.push({
      scenario: "1.AfterIntent",
      clientAckBeforeCrash: false,
      postRestoreFloorBeforeRetry: 0,
      postRestoreStatusBeforeRetry: "active(S0)",
      postRetryFloor: retryRes.floor,
      grant2Dispatches: host2.mockDispatches["A:K:grant_2"],
      controlBDispatches: host2.mockDispatches["B:KB:grant_B"],
      readiness: host2.readiness,
    });
  }

  // Scenario 2: Crash after off-host object write, before publishing head
  {
    const journal = new OffHostJournalStore(path.join(scratch, "s2"));
    const host1 = new GatewayHost(snapshotS, journal);
    let clientSawError = false;
    try {
      host1.reduceGrant("A", "K", "grant_2", opId, "after_object");
    } catch (e) {
      clientSawError = e.message === "CRASH_BARRIER:after_object";
    }
    assert.equal(clientSawError, true);
    assert.equal(
      fs.readdirSync(journal.objectsDir).length,
      1,
      "Orphan object exists",
    );

    // Restore from old snapshot S on new host -> head is still 0 (orphan object NOT in effect across disaster)
    const host2 = new GatewayHost(snapshotS, journal);
    const restoreRes = host2.restoreAndVerifyReadiness();
    assert.equal(restoreRes.ready, true);
    assert.equal(restoreRes.headSeq, 0);
    assert.equal(host2.db.keys["A:K"].floor, 0);

    // Retry same operationId -> reuses/publishes seq=1 cleanly, single effect at floor 2
    const retryRes = host2.reduceGrant("A", "K", "grant_2", opId, "none");
    assert.equal(retryRes.clientAck, true);
    assert.equal(retryRes.floor, 2);
    assert.equal(retryRes.headSeq, 1);
    assert.equal(host2.tryDispatch("A", "K", "grant_2").allowed, false);
    assert.equal(host2.tryDispatch("B", "KB", "grant_B").allowed, true);
    summary.push({
      scenario: "2.AfterObjectPreHead",
      clientAckBeforeCrash: false,
      postRestoreFloorBeforeRetry: 0,
      postRestoreStatusBeforeRetry: "active(orphan_unpub)",
      postRetryFloor: retryRes.floor,
      grant2Dispatches: host2.mockDispatches["A:K:grant_2"],
      controlBDispatches: host2.mockDispatches["B:KB:grant_B"],
      readiness: host2.readiness,
    });
  }

  // Scenario 3: Crash after publishing head, before HTTP response to client
  {
    const journal = new OffHostJournalStore(path.join(scratch, "s3"));
    const host1 = new GatewayHost(snapshotS, journal);
    let clientSawError = false;
    try {
      host1.reduceGrant("A", "K", "grant_2", opId, "after_head");
    } catch (e) {
      clientSawError = e.message === "CRASH_BARRIER:after_head";
    }
    assert.equal(clientSawError, true);
    assert.equal(journal.readHead().seq, 1);

    // Restore from old snapshot S (K is at policyVersion=1) -> replay forces K into review_required BEFORE readiness
    const host2 = new GatewayHost(snapshotS, journal);
    const restoreRes = host2.restoreAndVerifyReadiness();
    assert.equal(restoreRes.ready, true);
    assert.equal(restoreRes.headSeq, 1);
    const preRetryFloor = host2.db.keys["A:K"].floor;
    const preRetryStatus = host2.db.keys["A:K"].status;
    assert.equal(preRetryFloor, 2);
    assert.equal(preRetryStatus, "review_required");

    // Check dispatches BEFORE retry: K (including grant_2) = 0; B = 1
    assert.equal(host2.tryDispatch("A", "K", "grant_2").allowed, false);
    assert.equal(host2.tryDispatch("A", "K", "grant_1").allowed, false);
    assert.equal(host2.tryDispatch("B", "KB", "grant_B").allowed, true);

    // Retry same operationId -> idempotent, floor remains 2 (no bump to 3)
    const retryRes = host2.reduceGrant("A", "K", "grant_2", opId, "none");
    assert.equal(retryRes.reusedOperationId, true);
    assert.equal(retryRes.floor, 2);
    assert.equal(host2.tryDispatch("A", "K", "grant_2").allowed, false);
    summary.push({
      scenario: "3.AfterHeadPreResp",
      clientAckBeforeCrash: false,
      postRestoreFloorBeforeRetry: preRetryFloor,
      postRestoreStatusBeforeRetry: preRetryStatus,
      postRetryFloor: retryRes.floor,
      grant2Dispatches: host2.mockDispatches["A:K:grant_2"],
      controlBDispatches: host2.mockDispatches["B:KB:grant_B"],
      readiness: host2.readiness,
    });
  }

  // Scenario 4: Missing head / broken marker chain -> readiness CLOSED, 0 egress; recover chain -> ready
  {
    const journal = new OffHostJournalStore(path.join(scratch, "s4"));
    const host1 = new GatewayHost(snapshotS, journal);
    try {
      host1.reduceGrant("A", "K", "grant_2", opId, "after_head");
    } catch {
      /* expected */
    }

    // Corrupt: delete published object seq=1 while head points to seq=1
    const obj1Path = path.join(
      journal.objectsDir,
      `${journal.readHead().hash}.json`,
    );
    const savedObj1 = fs.readFileSync(obj1Path, "utf8");
    fs.unlinkSync(obj1Path);

    const host2 = new GatewayHost(snapshotS, journal);
    const failRestore = host2.restoreAndVerifyReadiness();
    assert.equal(failRestore.ready, false);
    assert.equal(failRestore.reason, "missing_object_seq_1");
    assert.equal(host2.readiness, false);
    assert.equal(host2.egressEnabled, false);
    assert.equal(host2.tryDispatch("A", "K", "grant_2").allowed, false);
    assert.equal(host2.tryDispatch("B", "KB", "grant_B").allowed, false);

    // Also test missing head.json completely
    const savedHead = fs.readFileSync(journal.headPath, "utf8");
    fs.unlinkSync(journal.headPath);
    const reopenedHost = new GatewayHost(
      snapshotS,
      new OffHostJournalStore(journal.dir),
    );
    const failMissingHead = reopenedHost.restoreAndVerifyReadiness();
    assert.equal(failMissingHead.ready, false);
    assert.equal(failMissingHead.reason, "missing_head");

    // Recover both object & head -> replay succeeds, K locked review_required, B works
    fs.writeFileSync(obj1Path, savedObj1);
    fs.writeFileSync(journal.headPath, savedHead);
    const okRestore = host2.restoreAndVerifyReadiness();
    assert.equal(okRestore.ready, true);
    assert.equal(host2.db.keys["A:K"].status, "review_required");
    assert.equal(host2.tryDispatch("A", "K", "grant_2").allowed, false);
    assert.equal(host2.tryDispatch("B", "KB", "grant_B").allowed, true);
    summary.push({
      scenario: "4.MissingChain->Recovered",
      clientAckBeforeCrash: false,
      postRestoreFloorBeforeRetry: "blocked(0)->2",
      postRestoreStatusBeforeRetry: "not_ready->review_required",
      postRetryFloor: 2,
      grant2Dispatches: host2.mockDispatches["A:K:grant_2"],
      controlBDispatches: host2.mockDispatches["B:KB:grant_B"],
      readiness: host2.readiness,
    });
  }

  {
    const journal = new OffHostJournalStore(path.join(scratch, "orphan"));
    const original = new GatewayHost(snapshotS, journal);
    assert.throws(
      () => original.reduceGrant("A", "K", "grant_2", opId, "after_object"),
      /CRASH_BARRIER:after_object/,
    );

    const restored = new GatewayHost(snapshotS, journal);
    assert.equal(restored.restoreAndVerifyReadiness().ready, true);
    assert.equal(
      restored.reduceGrant("B", "KB", "grant_B", "op_reduce_B").clientAck,
      true,
    );
    const afterB = new GatewayHost(snapshotS, journal);
    assert.equal(afterB.restoreAndVerifyReadiness().ready, true);
    assert.equal(afterB.tryDispatch("A", "K", "grant_2").allowed, true);
    assert.equal(afterB.tryDispatch("B", "KB", "grant_B").allowed, false);

    assert.equal(afterB.reduceGrant("A", "K", "grant_2", opId).headSeq, 2);
    const finalRestore = new GatewayHost(snapshotS, journal);
    assert.equal(finalRestore.restoreAndVerifyReadiness().appliedMarkers, 2);
    assert.equal(finalRestore.db.keys["A:K"].floor, 2);
    assert.equal(finalRestore.db.keys["B:KB"].floor, 2);
    assert.equal(finalRestore.tryDispatch("A", "K", "grant_2").allowed, false);
    assert.equal(finalRestore.tryDispatch("B", "KB", "grant_B").allowed, false);
    console.log(
      "PASS: B publishes after A's orphan, then A retries and both floors replay.",
    );
  }

  console.log("=== T0-4 Journal & Host-Loss Restore Matrix ===");
  console.table(summary);
  console.log(
    "VERIFIED: Three crash barriers, broken/missing head, and cross-tenant orphan recovery.",
  );
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
