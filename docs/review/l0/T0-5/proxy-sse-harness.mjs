#!/usr/bin/env node
import assert from "node:assert/strict";
import http from "node:http";
import { performance } from "node:perf_hooks";

/**
 * T0-5 Lab Harness: Client -> Reverse Proxy (buffered vs unbuffered) -> Test Gateway -> Mock Upstream
 * Measures R09 pre/post-delta failure boundaries, empty success, slow-client backpressure,
 * client disconnect, and K1 revoke (I/O wait & post-delta) with concurrent K2 on a single monotonic clock.
 */

const nowMs = () => Number(performance.now().toFixed(3));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function percentile95(values) {
  assert(values.length > 0, "Need >=1 sample for p95");
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil(0.95 * sorted.length) - 1; // 1-based ceil(0.95 * N)
  return sorted[Math.min(idx, sorted.length - 1)];
}

// ---------------------------------------------------------------------------
// 1. Mock Upstream Server
// ---------------------------------------------------------------------------
function startMockUpstream(timeline) {
  const stats = {
    dispatchesByKey: { K1: 0, K2: 0 },
    abortsByKey: { K1: 0, K2: 0 },
  };
  const ioWaiters = new Map(); // runId -> resolve

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const keyId = req.headers["x-test-key"] || "K1";
    const runId = req.headers["x-run-id"] || "run";
    const mode = req.headers["x-mock-mode"] || "normal";
    const attempt = Number(req.headers["x-attempt"] || "1");

    stats.dispatchesByKey[keyId] = (stats.dispatchesByKey[keyId] || 0) + 1;

    const recordAbort = () => {
      if (!res.writableFinished) {
        stats.abortsByKey[keyId] = (stats.abortsByKey[keyId] || 0) + 1;
        timeline.push({
          runId,
          keyId,
          attempt,
          proxyConfig: "mock",
          eventType: "mock_abort_received",
          timestampMs: nowMs(),
          bytes: 0,
        });
      }
    };

    if (mode === "err-after-header" && attempt === 1) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.flushHeaders?.();
      await sleep(5);
      res.destroy(new Error("upstream_fail_after_header"));
      return;
    }

    if (mode === "err-after-open" && attempt === 1) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      const openFrame = `data: ${JSON.stringify({ id: "att1", choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] })}\n\n`;
      res.write(openFrame);
      await sleep(5);
      res.destroy(new Error("upstream_fail_after_open_event"));
      return;
    }

    if (mode === "err-after-header" || mode === "err-after-open") {
      // Attempt 2 succeeds cleanly
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.write(
        `data: ${JSON.stringify({ id: "att2", choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({ id: "att2", choices: [{ index: 0, delta: { content: "Recovered_Attempt_2" }, finish_reason: null }] })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({ id: "att2", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      );
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    if (mode === "err-after-text" || mode === "err-after-tool") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.write(
        `data: ${JSON.stringify({ id: "mid1", choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] })}\n\n`,
      );
      if (mode === "err-after-text") {
        res.write(
          `data: ${JSON.stringify({ id: "mid1", choices: [{ index: 0, delta: { content: "FirstTextByte" }, finish_reason: null }] })}\n\n`,
        );
      } else {
        res.write(
          `data: ${JSON.stringify({ id: "mid1", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "tc1", type: "function", function: { name: "read", arguments: '{"p":' } }] }, finish_reason: null }] })}\n\n`,
        );
      }
      await sleep(10);
      res.destroy(new Error("upstream_midstream_crash"));
      return;
    }

    if (mode === "empty-success") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.write(
        `data: ${JSON.stringify({ id: "empty1", choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({ id: "empty1", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      );
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    if (mode === "slow-flood") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.on("close", recordAbort);
      const pad = "x".repeat(2048);
      for (let i = 0; i < 40; i++) {
        if (res.destroyed || res.writableEnded) break;
        const ok = res.write(
          `data: ${JSON.stringify({ id: "flood", seq: i, choices: [{ index: 0, delta: { content: pad }, finish_reason: null }] })}\n\n`,
        );
        if (!ok) {
          await new Promise((r) => res.once("drain", r));
        }
      }
      if (!res.destroyed && !res.writableEnded) {
        res.write("data: [DONE]\n\n");
        res.end();
      }
      return;
    }

    if (mode === "hang-io") {
      // Wait at I/O barrier before sending headers/first chunk until aborted!
      let closed = false;
      const onDone = () => {
        if (!closed) {
          closed = true;
          recordAbort();
          ioWaiters.get(runId)?.();
        }
      };
      req.socket.on("close", onDone);
      res.on("close", onDone);
      await new Promise((resolve) => ioWaiters.set(runId, resolve));
      if (!res.headersSent && !closed) {
        res.writeHead(504).end();
      }
      return;
    }

    if (mode === "hold-after-delta" || mode === "steady-k2") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.on("close", recordAbort);
      res.write(
        `data: ${JSON.stringify({ id: keyId, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({ id: keyId, choices: [{ index: 0, delta: { content: `${keyId}_delta_0` }, finish_reason: null }] })}\n\n`,
      );
      let seq = 1;
      const timer = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          clearInterval(timer);
          return;
        }
        if (mode === "steady-k2" && seq >= 12) {
          clearInterval(timer);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        res.write(
          `data: ${JSON.stringify({ id: keyId, choices: [{ index: 0, delta: { content: `${keyId}_delta_${seq++}` }, finish_reason: null }] })}\n\n`,
        );
      }, 15);
      res.on("close", () => clearInterval(timer));
      return;
    }

    res.writeHead(400).end("invalid mock mode");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        stats,
        url: `http://127.0.0.1:${server.address().port}`,
      });
    });
  });
}

// ---------------------------------------------------------------------------
// 2. Test Gateway (R07 gate + abort registry + R09 pre-delta buffer)
// ---------------------------------------------------------------------------
function startTestGateway(upstreamUrl, timeline) {
  const revokedKeys = new Set();
  const activeHandles = new Map(); // keyId -> Set<{ abortController, stopForward }>
  const maxPreDeltaBufferBytes = 16 * 1024;
  let peakGatewayBufferBytes = 0;

  function registerHandle(keyId, handle) {
    if (!activeHandles.has(keyId)) activeHandles.set(keyId, new Set());
    activeHandles.get(keyId).add(handle);
  }
  function unregisterHandle(keyId, handle) {
    activeHandles.get(keyId)?.delete(handle);
  }

  function revokeKey(keyId, runId) {
    const revokeReceivedAt = nowMs();
    revokedKeys.add(keyId);
    timeline.push({
      runId,
      keyId,
      attempt: 0,
      proxyConfig: "gateway",
      eventType: "revoke_received",
      timestampMs: revokeReceivedAt,
      bytes: 0,
    });
    const handles = [...(activeHandles.get(keyId) || [])];
    const measurements = [];
    for (const h of handles) {
      h.stopForward();
      const stopForwardAt = nowMs();
      timeline.push({
        runId,
        keyId,
        attempt: h.attempt,
        proxyConfig: h.proxyConfig,
        eventType: "gateway_stop_forward",
        timestampMs: stopForwardAt,
        bytes: 0,
      });
      h.abortController.abort();
      const sendAbortAt = nowMs();
      timeline.push({
        runId,
        keyId,
        attempt: h.attempt,
        proxyConfig: h.proxyConfig,
        eventType: "gateway_send_abort",
        timestampMs: sendAbortAt,
        bytes: 0,
      });
      measurements.push({
        stopForwardLatencyMs: Number(
          (stopForwardAt - revokeReceivedAt).toFixed(3),
        ),
        sendAbortLatencyMs: Number((sendAbortAt - revokeReceivedAt).toFixed(3)),
        turnMaxMs: Number(
          (Math.max(stopForwardAt, sendAbortAt) - revokeReceivedAt).toFixed(3),
        ),
      });
    }
    return { revokeReceivedAt, measurements };
  }

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBody = Buffer.concat(chunks);
    const keyId = req.headers["x-test-key"] || "K1";
    const runId = req.headers["x-run-id"] || "run";
    const mockMode = req.headers["x-mock-mode"] || "normal";
    const proxyConfig = req.headers["x-proxy-config"] || "direct";
    const optInRetry = req.headers["x-optin-retry"] === "true";

    if (revokedKeys.has(keyId)) {
      res
        .writeHead(401, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: { code: "key_revoked" } }));
      return;
    }

    let clientClosed = false;
    let headersSent = false;
    const maxAttempts = optInRetry ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (revokedKeys.has(keyId) || clientClosed) break;

      const abortController = new AbortController();
      let forwardStopped = false;
      const handle = {
        attempt,
        proxyConfig,
        abortController,
        stopForward: () => {
          forwardStopped = true;
        },
      };
      registerHandle(keyId, handle);

      const onClientClose = () => {
        clientClosed = true;
        if (!forwardStopped) {
          forwardStopped = true;
          timeline.push({
            runId,
            keyId,
            attempt,
            proxyConfig,
            eventType: "client_disconnect_abort",
            timestampMs: nowMs(),
            bytes: 0,
          });
          abortController.abort();
        }
      };
      res.once("close", onClientClose);

      let committed = false;
      const preDeltaBuf = [];
      let preDeltaBytes = 0;

      try {
        const upRes = await fetch(`${upstreamUrl}/v1/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-test-key": keyId,
            "x-run-id": runId,
            "x-mock-mode": mockMode,
            "x-attempt": String(attempt),
          },
          body: rawBody,
          signal: abortController.signal,
        });

        const reader = upRes.body.getReader();
        const dec = new TextDecoder();
        let lineBuf = "";

        while (true) {
          if (forwardStopped || clientClosed) break;
          const { done, value } = await reader.read();
          if (done) {
            if (!forwardStopped && !clientClosed) {
              if (!headersSent) {
                res.writeHead(200, {
                  "Content-Type": "text/event-stream",
                  "Cache-Control": "no-cache",
                  "X-Accel-Buffering": "no",
                });
                headersSent = true;
              }
              for (const b of preDeltaBuf) res.write(b);
              preDeltaBuf.length = 0;
              res.end();
            }
            break;
          }
          if (forwardStopped || clientClosed) {
            await reader.cancel().catch(() => {});
            break;
          }

          lineBuf += dec.decode(value, { stream: true });
          let nl;
          while ((nl = lineBuf.indexOf("\n\n")) !== -1) {
            const frame = lineBuf.slice(0, nl + 2);
            lineBuf = lineBuf.slice(nl + 2);
            const dataLine = frame
              .split("\n")
              .find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const payload = dataLine.slice(5).trim();
            let isDeltaByte = false;
            if (payload !== "[DONE]") {
              const obj = JSON.parse(payload);
              const d = obj?.choices?.[0]?.delta;
              if (
                (d?.content && d.content.length > 0) ||
                (Array.isArray(d?.tool_calls) && d.tool_calls.length > 0)
              ) {
                isDeltaByte = true;
              }
            }

            if (!committed && !isDeltaByte) {
              // Hold opening/empty event in bounded pre-delta buffer
              preDeltaBuf.push(frame);
              preDeltaBytes += Buffer.byteLength(frame);
              if (preDeltaBytes > peakGatewayBufferBytes)
                peakGatewayBufferBytes = preDeltaBytes;
              if (preDeltaBytes > maxPreDeltaBufferBytes) {
                throw new Error("pre_delta_buffer_exceeded");
              }
              continue;
            }

            if (!committed && isDeltaByte) {
              committed = true;
              if (!headersSent) {
                res.writeHead(200, {
                  "Content-Type": "text/event-stream",
                  "Cache-Control": "no-cache",
                  "X-Accel-Buffering": "no",
                });
                headersSent = true;
              }
              for (const buffered of preDeltaBuf) {
                res.write(buffered);
                timeline.push({
                  runId,
                  keyId,
                  attempt,
                  proxyConfig,
                  eventType: "gateway_flush_open",
                  timestampMs: nowMs(),
                  bytes: Buffer.byteLength(buffered),
                });
              }
              preDeltaBuf.length = 0;
              preDeltaBytes = 0;
            }

            if (!forwardStopped && !clientClosed) {
              const ok = res.write(frame);
              timeline.push({
                runId,
                keyId,
                attempt,
                proxyConfig,
                eventType: "gateway_forward_delta",
                timestampMs: nowMs(),
                bytes: Buffer.byteLength(frame),
              });
              if (!ok) {
                await new Promise((r) => res.once("drain", r));
              }
            }
          }
        }
        res.removeListener("close", onClientClose);
        unregisterHandle(keyId, handle);
        if (forwardStopped && !res.writableEnded) {
          if (!headersSent) {
            res
              .writeHead(401, { "Content-Type": "application/json" })
              .end(JSON.stringify({ error: { code: "key_revoked" } }));
          } else {
            res.write(
              `data: ${JSON.stringify({ error: { code: "key_revoked", message: "Stream aborted" } })}\n\n`,
            );
            res.end();
          }
        }
        return;
      } catch (err) {
        res.removeListener("close", onClientClose);
        unregisterHandle(keyId, handle);
        if (forwardStopped || clientClosed) {
          if (!res.writableEnded) {
            if (!headersSent) res.writeHead(401).end();
            else {
              res.write(
                `data: ${JSON.stringify({ error: { code: "stream_aborted" } })}\n\n`,
              );
              res.end();
            }
          }
          return;
        }
        if (!committed && attempt < maxAttempts) {
          // Safe to retry before first content/tool delta byte!
          timeline.push({
            runId,
            keyId,
            attempt,
            proxyConfig,
            eventType: "pre_delta_retry_discard",
            timestampMs: nowMs(),
            bytes: 0,
          });
          continue;
        }
        // Committed or out of attempts -> terminate with error (never fake [DONE])
        if (!headersSent) {
          res.writeHead(502, { "Content-Type": "application/json" }).end(
            JSON.stringify({
              error: { code: "upstream_failed", message: err.message },
            }),
          );
        } else if (!res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({ error: { code: "upstream_stream_error", message: err.message } })}\n\n`,
          );
          res.end();
        }
        return;
      }
    }
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        url: `http://127.0.0.1:${server.address().port}`,
        revokeKey,
        resetRevocations: () => revokedKeys.clear(),
        getPeakGatewayBufferBytes: () => peakGatewayBufferBytes,
      });
    });
  });
}

// ---------------------------------------------------------------------------
// 3. Configurable Reverse Proxy (proxy_unbuffered vs proxy_buffered)
// ---------------------------------------------------------------------------
function startReverseProxy(
  targetUrl,
  { buffered = false, bufferFlushBytes = 32768, bufferHoldMs = 300 } = {},
) {
  const target = new URL(targetUrl);
  let peakProxyBufferBytes = 0;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);

    let upCompleted = false;
    const upReq = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: target.host },
      },
      (upRes) => {
        res.writeHead(upRes.statusCode, upRes.headers);
        res.flushHeaders?.();
        upRes.on("end", () => {
          upCompleted = true;
        });

        if (!buffered) {
          // Unbuffered SSE proxy: pass chunks immediately with standard Node backpressure
          upRes.on("data", (chunk) => {
            const ok = res.write(chunk);
            if (!ok) upRes.pause();
          });
          res.on("drain", () => upRes.resume());
          upRes.on("end", () => res.end());
          upRes.on("error", () => res.destroy());
          return;
        }

        // Buffered proxy simulation (e.g. proxy_buffering on without X-Accel-Buffering)
        let pending = [];
        let pendingBytes = 0;
        let flushTimer = null;
        const flush = () => {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }
          if (pendingBytes === 0 || res.destroyed || res.writableEnded) return;
          const merged = Buffer.concat(pending);
          pending = [];
          pendingBytes = 0;
          res.write(merged);
        };
        upRes.on("data", (chunk) => {
          pending.push(chunk);
          pendingBytes += chunk.length;
          if (pendingBytes > peakProxyBufferBytes)
            peakProxyBufferBytes = pendingBytes;
          if (pendingBytes >= bufferFlushBytes) {
            flush();
          } else if (!flushTimer) {
            flushTimer = setTimeout(flush, bufferHoldMs);
          }
        });
        upRes.on("end", () => {
          flush();
          if (!res.writableEnded) res.end();
        });
        upRes.on("error", () => res.destroy());
        res.on("close", () => {
          if (flushTimer) clearTimeout(flushTimer);
        });
      },
    );
    res.on("close", () => {
      if (!upCompleted) upReq.destroy();
    });
    upReq.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    upReq.end(body);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        server,
        url: `http://127.0.0.1:${server.address().port}`,
        getPeakProxyBufferBytes: () => peakProxyBufferBytes,
      });
    });
  });
}

// ---------------------------------------------------------------------------
// 4. Client Helper (Node http.request for exact socket/backpressure control)
// ---------------------------------------------------------------------------
function sseEventType(frame) {
  const data = frame.split("\n").find((line) => line.startsWith("data:"));
  if (!data) return "other";
  const payload = data.slice(5).trim();
  if (payload === "[DONE]") return "done";
  const event = JSON.parse(payload);
  if (event.error) {
    return ["key_revoked", "stream_aborted"].includes(event.error.code)
      ? "abort_error"
      : "error";
  }
  const delta = event.choices?.[0]?.delta;
  if (delta?.tool_calls?.length) return "tool";
  if (delta?.content?.length) return "text";
  return "other";
}

function callSSE(
  baseUrl,
  {
    keyId,
    runId,
    mockMode,
    proxyConfig,
    optInRetry = false,
    readDelayMs = 0,
    abortAfterBytes = 0,
    onFirstDelta = null,
  },
) {
  return new Promise((resolve, reject) => {
    const u = new URL(`${baseUrl}/v1/chat/completions`);
    const payload = JSON.stringify({
      model: "gpt-4o",
      stream: true,
      messages: [{ role: "user", content: "hi" }],
    });
    let statusCode = 0;
    let body = "";
    let totalBytes = 0;
    let firstDeltaAt = null;
    let pendingFrame = "";
    const events = [];
    const t0 = nowMs();
    const finish = (clientAborted) =>
      resolve({
        statusCode,
        body,
        totalBytes,
        events,
        elapsedMs: nowMs() - t0,
        clientAborted,
      });

    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          "x-test-key": keyId,
          "x-run-id": runId,
          "x-mock-mode": mockMode,
          "x-proxy-config": proxyConfig,
          "x-optin-retry": String(optInRetry),
        },
      },
      (res) => {
        statusCode = res.statusCode;
        const isSse =
          res.headers["content-type"]?.startsWith("text/event-stream");
        res.setEncoding("utf8");
        res.on("data", async (chunk) => {
          const ts = nowMs();
          totalBytes += Buffer.byteLength(chunk);
          body += chunk;
          if (isSse) {
            pendingFrame += chunk;
            let boundary;
            while ((boundary = pendingFrame.indexOf("\n\n")) !== -1) {
              const frame = pendingFrame.slice(0, boundary + 2);
              pendingFrame = pendingFrame.slice(boundary + 2);
              const type = sseEventType(frame);
              const bytes = Buffer.byteLength(frame);
              events.push({ type, timestampMs: ts, bytes });
              timeline.push({
                runId,
                keyId,
                attempt: null,
                proxyConfig,
                eventType: `client_${type}`,
                timestampMs: ts,
                bytes,
              });
              if (
                firstDeltaAt === null &&
                (type === "text" || type === "tool")
              ) {
                firstDeltaAt = ts;
                onFirstDelta?.();
              }
            }
          }
          if (
            abortAfterBytes > 0 &&
            firstDeltaAt !== null &&
            totalBytes >= abortAfterBytes
          ) {
            req.destroy();
            finish(true);
            return;
          }
          if (readDelayMs > 0) {
            res.pause();
            await sleep(readDelayMs);
            res.resume();
          }
        });
        res.on("end", () => {
          finish(false);
        });
        res.on("error", () => {
          finish(true);
        });
      },
    );
    req.on("error", (err) => {
      if (abortAfterBytes > 0) {
        finish(true);
      } else {
        reject(err);
      }
    });
    req.end(payload);
    if (abortAfterBytes === -1) {
      // Abort before delta (while waiting in I/O)
      setTimeout(() => {
        req.destroy();
        finish(true);
      }, 25);
    }
  });
}

// ---------------------------------------------------------------------------
// 5. Run Full T0-5 Suite
// ---------------------------------------------------------------------------
const timeline = [];
const mock = await startMockUpstream(timeline);
const gw = await startTestGateway(mock.url, timeline);
const proxyUnbuf = await startReverseProxy(gw.url, { buffered: false });
const proxyBuf = await startReverseProxy(gw.url, {
  buffered: true,
  bufferFlushBytes: 32768,
  bufferHoldMs: 300,
});

try {
  // 5A. R09 Retry / Commit Boundary cases (unbuffered proxy)
  const dBefore = { ...mock.stats.dispatchesByKey };
  const cHeader = await callSSE(proxyUnbuf.url, {
    keyId: "K1",
    runId: "r-err-hdr",
    mockMode: "err-after-header",
    proxyConfig: "proxy_unbuffered",
    optInRetry: true,
  });
  assert.equal(cHeader.statusCode, 200);
  assert(cHeader.body.includes("Recovered_Attempt_2"));
  assert(!cHeader.body.includes("att1"), "Attempt 1 discarded cleanly");
  assert.equal(mock.stats.dispatchesByKey.K1 - dBefore.K1, 2);

  const dOpen = mock.stats.dispatchesByKey.K1;
  const cOpen = await callSSE(proxyUnbuf.url, {
    keyId: "K1",
    runId: "r-err-open",
    mockMode: "err-after-open",
    proxyConfig: "proxy_unbuffered",
    optInRetry: true,
  });
  assert.equal(cOpen.statusCode, 200);
  assert(cOpen.body.includes("Recovered_Attempt_2"));
  assert(
    !cOpen.body.includes("att1"),
    "Buffered opening event of attempt 1 must be discarded",
  );
  assert.equal(mock.stats.dispatchesByKey.K1 - dOpen, 2);

  const dText = mock.stats.dispatchesByKey.K1;
  const cText = await callSSE(proxyUnbuf.url, {
    keyId: "K1",
    runId: "r-err-text",
    mockMode: "err-after-text",
    proxyConfig: "proxy_unbuffered",
    optInRetry: true,
  });
  assert(cText.body.includes("FirstTextByte"));
  assert(cText.body.includes("upstream_stream_error"));
  assert(
    !cText.body.includes("[DONE]"),
    "Mid-stream error must NOT emit fake [DONE]",
  );
  assert.equal(
    mock.stats.dispatchesByKey.K1 - dText,
    1,
    "0 retries after first text byte",
  );

  const dTool = mock.stats.dispatchesByKey.K1;
  const cTool = await callSSE(proxyUnbuf.url, {
    keyId: "K1",
    runId: "r-err-tool",
    mockMode: "err-after-tool",
    proxyConfig: "proxy_unbuffered",
    optInRetry: true,
  });
  assert(cTool.body.includes("tool_calls"));
  assert(cTool.body.includes("upstream_stream_error"));
  assert(!cTool.body.includes("[DONE]"));
  assert.equal(
    mock.stats.dispatchesByKey.K1 - dTool,
    1,
    "0 retries after first tool delta byte",
  );

  // 5B. Empty success + Slow client backpressure comparison
  const cEmpty = await callSSE(proxyUnbuf.url, {
    keyId: "K1",
    runId: "r-empty",
    mockMode: "empty-success",
    proxyConfig: "proxy_unbuffered",
  });
  assert(
    cEmpty.body.includes('"finish_reason":"stop"') &&
      cEmpty.body.includes("data: [DONE]"),
  );
  assert.equal(cEmpty.events.filter(({ type }) => type === "done").length, 1);

  const slowDirect = await callSSE(gw.url, {
    keyId: "K2",
    runId: "r-slow-direct",
    mockMode: "slow-flood",
    proxyConfig: "direct",
    readDelayMs: 8,
  });
  const slowUnbuf = await callSSE(proxyUnbuf.url, {
    keyId: "K2",
    runId: "r-slow-unbuf",
    mockMode: "slow-flood",
    proxyConfig: "proxy_unbuffered",
    readDelayMs: 8,
  });
  const slowBuf = await callSSE(proxyBuf.url, {
    keyId: "K2",
    runId: "r-slow-buf",
    mockMode: "slow-flood",
    proxyConfig: "proxy_buffered",
    readDelayMs: 8,
  });
  assert.equal(slowDirect.totalBytes, slowUnbuf.totalBytes);
  assert.equal(slowUnbuf.totalBytes, slowBuf.totalBytes);

  // 5C. Client disconnect before & after delta
  const abortsBefore = mock.stats.abortsByKey.K1;
  const dDisc1 = mock.stats.dispatchesByKey.K1;
  await callSSE(proxyUnbuf.url, {
    keyId: "K1",
    runId: "r-disc-pre",
    mockMode: "hang-io",
    proxyConfig: "proxy_unbuffered",
    abortAfterBytes: -1,
  });
  await sleep(30);
  await callSSE(proxyUnbuf.url, {
    keyId: "K1",
    runId: "r-disc-post",
    mockMode: "hold-after-delta",
    proxyConfig: "proxy_unbuffered",
    abortAfterBytes: 50,
  });
  await sleep(30);
  assert.equal(mock.stats.dispatchesByKey.K1 - dDisc1, 2);
  assert.equal(
    mock.stats.abortsByKey.K1 - abortsBefore,
    2,
    "Both disconnects must trigger mock abort",
  );

  // 5D. 30-sample Revoke K1 (15 I/O-wait + 15 post-delta) with concurrent K2 on proxy_unbuffered
  async function runRevokeBatch(proxyUrl, proxyConfig, samples = 30) {
    const turnMaxList = [];
    const stopForwardList = [];
    const sendAbortList = [];
    let k2ContinuedCount = 0;
    let contentFramesAfterRevoke = 0;
    let contentFrameBytesAfterRevoke = 0;
    let revokeErrorFramesAfterRevoke = 0;

    for (let i = 0; i < samples; i++) {
      gw.resetRevocations();
      const mode = i % 2 === 0 ? "hang-io" : "hold-after-delta";
      const runId = `rev-${proxyConfig}-${i}`;
      const k1BeforeDispatches = mock.stats.dispatchesByKey.K1;
      const k1BeforeAborts = mock.stats.abortsByKey.K1;

      const k2Promise = callSSE(proxyUrl, {
        keyId: "K2",
        runId: `${runId}-k2`,
        mockMode: "steady-k2",
        proxyConfig,
      });

      let revokeInfo = null;
      const k1Promise = callSSE(proxyUrl, {
        keyId: "K1",
        runId,
        mockMode: mode,
        proxyConfig,
        onFirstDelta:
          mode === "hold-after-delta"
            ? () => {
                if (!revokeInfo) revokeInfo = gw.revokeKey("K1", runId);
              }
            : null,
      });

      if (mode === "hang-io") {
        await sleep(15);
        revokeInfo = gw.revokeKey("K1", runId);
      }

      const [k1Res, k2Res] = await Promise.all([k1Promise, k2Promise]);
      await sleep(15); // allow mock socket close callback

      assert(
        revokeInfo && revokeInfo.measurements.length === 1,
        `Expected 1 K1 measurement in ${runId}`,
      );
      const m = revokeInfo.measurements[0];
      stopForwardList.push(m.stopForwardLatencyMs);
      sendAbortList.push(m.sendAbortLatencyMs);
      turnMaxList.push(m.turnMaxMs);

      const denied = await callSSE(proxyUrl, {
        keyId: "K1",
        runId: `${runId}-denied`,
        mockMode: "hang-io",
        proxyConfig,
      });
      assert.equal(denied.statusCode, 401);
      assert.equal(mock.stats.dispatchesByKey.K1 - k1BeforeDispatches, 1);
      assert.equal(mock.stats.abortsByKey.K1 - k1BeforeAborts, 1);
      const isAfterRevoke = ({ timestampMs }) =>
        timestampMs > revokeInfo.revokeReceivedAt;
      const isContent = ({ type }) => type === "text" || type === "tool";
      if (
        k2Res.events.some(
          (event) => isAfterRevoke(event) && isContent(event),
        ) &&
        k2Res.events.some(({ type }) => type === "done")
      ) {
        k2ContinuedCount++;
      }
      for (const event of k1Res.events.filter(isAfterRevoke)) {
        if (isContent(event)) {
          contentFramesAfterRevoke++;
          contentFrameBytesAfterRevoke += event.bytes;
        }
        if (event.type === "abort_error") revokeErrorFramesAfterRevoke++;
      }
    }

    return {
      proxyConfig,
      samples,
      stopForwardMaxMs: Math.max(...stopForwardList),
      stopForwardP95Ms: percentile95(stopForwardList),
      sendAbortMaxMs: Math.max(...sendAbortList),
      sendAbortP95Ms: percentile95(sendAbortList),
      turnMaxMs: Math.max(...turnMaxList),
      turnP95Ms: percentile95(turnMaxList),
      k2ContinuedCount,
      contentFramesAfterRevoke,
      contentFrameBytesAfterRevoke,
      revokeErrorFramesAfterRevoke,
    };
  }

  const unbufRevokeStats = await runRevokeBatch(
    proxyUnbuf.url,
    "proxy_unbuffered",
    30,
  );
  const bufRevokeStats = await runRevokeBatch(
    proxyBuf.url,
    "proxy_buffered",
    10,
  );

  assert(
    unbufRevokeStats.turnMaxMs <= 5000,
    "Unbuffered revoke max must be <= 5000 ms",
  );
  assert(
    unbufRevokeStats.turnP95Ms <= 1000,
    "Unbuffered revoke p95 must be <= 1000 ms",
  );
  assert.equal(
    unbufRevokeStats.k2ContinuedCount,
    30,
    "K2 must continue on all 30 samples",
  );
  assert.equal(
    unbufRevokeStats.contentFramesAfterRevoke,
    0,
    "K1 must not receive later text/tool events in the unbuffered fixture",
  );
  assert(
    unbufRevokeStats.revokeErrorFramesAfterRevoke > 0,
    "Revoke error events are observed separately from text/tool",
  );

  console.log("=== T0-5 Slow Client & Backpressure Comparison ===");
  console.table([
    {
      config: "direct",
      bytes: slowDirect.totalBytes,
      elapsedMs: Number(slowDirect.elapsedMs.toFixed(1)),
      peakGwBufB: gw.getPeakGatewayBufferBytes(),
      peakProxyBufB: 0,
    },
    {
      config: "proxy_unbuffered",
      bytes: slowUnbuf.totalBytes,
      elapsedMs: Number(slowUnbuf.elapsedMs.toFixed(1)),
      peakGwBufB: gw.getPeakGatewayBufferBytes(),
      peakProxyBufB: proxyUnbuf.getPeakProxyBufferBytes(),
    },
    {
      config: "proxy_buffered",
      bytes: slowBuf.totalBytes,
      elapsedMs: Number(slowBuf.elapsedMs.toFixed(1)),
      peakGwBufB: gw.getPeakGatewayBufferBytes(),
      peakProxyBufB: proxyBuf.getPeakProxyBufferBytes(),
    },
  ]);

  console.log("=== T0-5 Revoke K1 Latency (N samples, K2 concurrent) ===");
  console.table([unbufRevokeStats, bufRevokeStats]);
  console.log(
    "=== T0-5 Sample Timelines (runId, keyId, attempt, proxyConfig, eventType, timestampMs, bytes) ===",
  );
  const sampleRuns = new Set([
    "r-err-open",
    "rev-proxy_unbuffered-0",
    "rev-proxy_unbuffered-1",
  ]);
  console.table(timeline.filter((row) => sampleRuns.has(row.runId)));
  console.log("Mock totals:", mock.stats, "Timeline rows:", timeline.length);
  console.log("VERIFIED: All T0-5 cases passed.");
} finally {
  proxyBuf.server.close();
  proxyUnbuf.server.close();
  gw.server.close();
  mock.server.close();
}
