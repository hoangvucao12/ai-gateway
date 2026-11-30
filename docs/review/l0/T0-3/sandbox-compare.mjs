#!/usr/bin/env node
import assert from "node:assert/strict";
import http from "node:http";

/**
 * T0-3 Isolated Sandbox: Compare (A) extracted 9router helpers (registry/runtimeConfig/usageDb disabled)
 * vs (B) Narrow Rouca Chat adapter prototype.
 * Reference commit: 9router 5ae63d22847e07042e235b40e1d926b65e509013 (MIT).
 */

// ---------------------------------------------------------------------------
// 1. Mock OpenAI-compatible upstream HTTP/SSE server
// ---------------------------------------------------------------------------
const mockStats = { requests: 0, aborts: 0 };

function startMockUpstream() {
  const server = http.createServer(async (req, res) => {
    mockStats.requests++;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const scenario = req.headers["x-mock-scenario"] || "json-text";

    if (scenario === "json-text") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "chatcmpl-mock-1",
          object: "chat.completion",
          created: 1700000000,
          model: body.model,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "Xin chao" },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        }),
      );
      return;
    }

    if (scenario === "json-no-usage") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: "chatcmpl-mock-2",
          object: "chat.completion",
          created: 1700000000,
          model: body.model,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "No usage" },
              finish_reason: "stop",
            },
          ],
        }),
      );
      return;
    }

    if (scenario === "sse-tool-with-usage" || scenario === "sse-no-usage") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      const frames = [
        `data: ${JSON.stringify({ id: "chatcmpl-sse-1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: null }, finish_reason: null }] })}\n\n`,
        `data: ${JSON.stringify({ id: "chatcmpl-sse-1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "get_weather", arguments: "" } }] }, finish_reason: null }] })}\n\n`,
        // Simulate provider omitting id on subsequent tool_call chunk (edge case tested by ensureStreamToolCallIds)
        `data: ${JSON.stringify({ id: "chatcmpl-sse-1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '{"city":"HN"}' } }] }, finish_reason: null }] })}\n\n`,
        `data: ${JSON.stringify({ id: "chatcmpl-sse-1", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`,
      ];
      if (scenario === "sse-tool-with-usage") {
        frames.push(
          `data: ${JSON.stringify({ id: "chatcmpl-sse-1", object: "chat.completion.chunk", choices: [], usage: { prompt_tokens: 12, completion_tokens: 7, total_tokens: 19 } })}\n\n`,
        );
      }
      frames.push("data: [DONE]\n\n");
      for (const f of frames) res.write(f);
      res.end();
      return;
    }

    if (scenario === "sse-hang-for-abort") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.write(
        `data: ${JSON.stringify({ id: "chatcmpl-abort-1", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "Start" }, finish_reason: null }] })}\n\n`,
      );
      const timer = setTimeout(() => {
        if (!res.writableEnded) res.end();
      }, 10000);
      res.on("close", () => {
        clearTimeout(timer);
        if (!res.writableFinished) mockStats.aborts++;
      });
      return;
    }

    res.writeHead(400).end("unknown scenario");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

// ---------------------------------------------------------------------------
// 2. (A) Extracted 9router Helpers (stubbed runtimeConfig / no usageDb / no registry)
// ---------------------------------------------------------------------------
function parseSSELine9Router(line, format = null) {
  if (!line) return null;
  if (format === "ollama") {
    const trimmed = line.trim();
    if (trimmed.startsWith("{")) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return null;
      }
    }
    return null;
  }
  if (line.charCodeAt(0) !== 100) return null; // 'd' = 100
  const data = line.slice(5).trim();
  if (data === "[DONE]") return { done: true };
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

function ensureStreamToolCallIds9Router(chunk, seenIds) {
  if (!chunk?.choices?.length) return false;
  let changed = false;
  for (const choice of chunk.choices) {
    const calls = choice?.delta?.tool_calls;
    if (!Array.isArray(calls)) continue;
    for (const tc of calls) {
      if (!tc || typeof tc !== "object") continue;
      if (typeof tc.id === "string" && tc.id.length > 0) {
        if (tc.index !== undefined) seenIds.set(tc.index, tc.id);
        continue;
      }
      const known = tc.index !== undefined ? seenIds.get(tc.index) : undefined;
      const id = known || `call_${tc.index ?? 0}_fallback`;
      tc.id = id;
      if (tc.index !== undefined) seenIds.set(tc.index, id);
      changed = true;
    }
  }
  return changed;
}

// Mirrors 9router streamHandler.js createStreamController (note the 500ms abort delay!)
function createStreamController9Router() {
  const abortController = new AbortController();
  let disconnected = false;
  let abortTimeout = null;
  return {
    signal: abortController.signal,
    isConnected: () => !disconnected,
    handleDisconnect: () => {
      if (disconnected) return;
      disconnected = true;
      abortTimeout = setTimeout(() => abortController.abort(), 500);
    },
    handleComplete: () => {
      if (disconnected) return;
      disconnected = true;
      if (abortTimeout) {
        clearTimeout(abortTimeout);
        abortTimeout = null;
      }
    },
    abort: () => abortController.abort(),
  };
}

async function runWith9RouterHelpers(
  baseUrl,
  scenario,
  body,
  { abortAfterFirstChunk = false } = {},
) {
  const ctrl = createStreamController9Router();
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-mock-scenario": scenario,
    },
    body: JSON.stringify(body),
    signal: ctrl.signal,
  });

  if (!body.stream) {
    const json = await res.json();
    const usage = json.usage
      ? {
          source: "exact",
          prompt: json.usage.prompt_tokens,
          completion: json.usage.completion_tokens,
        }
      : { source: "unknown", prompt: null, completion: null };
    return {
      status: res.status,
      json,
      usage,
      sawDone: null,
      abortDelayMs: null,
    };
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const seenIds = new Map();
  const events = [];
  let buf = "";
  let sawDone = false;
  let usage = { source: "unknown", prompt: null, completion: null };
  let abortDelayMs = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        const parsed = parseSSELine9Router(line.trimEnd());
        if (!parsed) continue;
        if (parsed.done) {
          sawDone = true;
          continue;
        }
        ensureStreamToolCallIds9Router(parsed, seenIds);
        if (parsed.usage) {
          usage = {
            source: "exact",
            prompt: parsed.usage.prompt_tokens,
            completion: parsed.usage.completion_tokens,
          };
        }
        events.push(parsed);
        if (abortAfterFirstChunk) {
          const disconnectAt = Date.now();
          ctrl.handleDisconnect(); // 9router waits 500ms!
          await new Promise((r) => {
            ctrl.signal.addEventListener(
              "abort",
              () => {
                abortDelayMs = Date.now() - disconnectAt;
                r();
              },
              { once: true },
            );
          });
          await reader.cancel().catch(() => {});
          return {
            status: res.status,
            events,
            usage,
            sawDone,
            abortDelayMs,
            elapsedMs: Date.now() - t0,
          };
        }
      }
    }
  } catch (err) {
    if (err.name !== "AbortError") throw err;
  }
  ctrl.handleComplete();
  return { status: res.status, events, usage, sawDone, abortDelayMs };
}

// ---------------------------------------------------------------------------
// 3. (B) Narrow Rouca Chat Adapter (~90 lines, zero 9router deps, immediate abort)
// ---------------------------------------------------------------------------
async function runWithNarrowAdapter(
  baseUrl,
  scenario,
  body,
  { abortAfterFirstChunk = false } = {},
) {
  const abortController = new AbortController();
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-mock-scenario": scenario,
    },
    body: JSON.stringify(body),
    signal: abortController.signal,
  });

  if (!body.stream) {
    const json = await res.json();
    const usage = json.usage
      ? {
          source: "exact",
          prompt: json.usage.prompt_tokens ?? null,
          completion: json.usage.completion_tokens ?? null,
        }
      : { source: "unknown", prompt: null, completion: null };
    return {
      status: res.status,
      json,
      usage,
      sawDone: null,
      abortDelayMs: null,
    };
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const seenToolIds = new Map();
  const events = [];
  let buf = "";
  let sawDone = false;
  let usage = { source: "unknown", prompt: null, completion: null };
  let abortDelayMs = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl).trimEnd();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") {
          sawDone = true;
          continue;
        }
        const chunk = JSON.parse(payload);
        // Preserve / normalize missing tool_call id across delta chunks
        for (const ch of chunk.choices || []) {
          for (const tc of ch?.delta?.tool_calls || []) {
            if (typeof tc.id === "string" && tc.id)
              seenToolIds.set(tc.index, tc.id);
            else if (tc.index !== undefined && seenToolIds.has(tc.index))
              tc.id = seenToolIds.get(tc.index);
          }
        }
        if (chunk.usage && typeof chunk.usage.prompt_tokens === "number") {
          usage = {
            source: "exact",
            prompt: chunk.usage.prompt_tokens,
            completion: chunk.usage.completion_tokens ?? null,
          };
        }
        events.push(chunk);
        if (abortAfterFirstChunk) {
          const disconnectAt = Date.now();
          abortController.abort(); // Immediate abort, 0ms artificial delay
          abortDelayMs = Date.now() - disconnectAt;
          await reader.cancel().catch(() => {});
          return {
            status: res.status,
            events,
            usage,
            sawDone,
            abortDelayMs,
            elapsedMs: Date.now() - t0,
          };
        }
      }
    }
  } catch (err) {
    if (err.name !== "AbortError") throw err;
  }
  return { status: res.status, events, usage, sawDone, abortDelayMs };
}

// ---------------------------------------------------------------------------
// 4. Run Golden Suite
// ---------------------------------------------------------------------------
const { server, baseUrl } = await startMockUpstream();
try {
  const results = [];

  for (const [label, runner] of [
    ["A:9router-helpers", runWith9RouterHelpers],
    ["B:narrow-adapter", runWithNarrowAdapter],
  ]) {
    const rJson = await runner(baseUrl, "json-text", {
      model: "gpt-4o",
      messages: [{ role: "user", content: "hi" }],
      stream: false,
    });
    assert.equal(rJson.json.choices[0].message.content, "Xin chao");
    assert.deepEqual(rJson.usage, {
      source: "exact",
      prompt: 10,
      completion: 4,
    });

    const rJsonNoUsage = await runner(baseUrl, "json-no-usage", {
      model: "gpt-4o",
      messages: [{ role: "user", content: "hi" }],
      stream: false,
    });
    assert.deepEqual(rJsonNoUsage.usage, {
      source: "unknown",
      prompt: null,
      completion: null,
    });

    const rSseTool = await runner(baseUrl, "sse-tool-with-usage", {
      model: "gpt-4o",
      messages: [{ role: "user", content: "w" }],
      stream: true,
    });
    assert.equal(rSseTool.sawDone, true);
    assert.equal(
      rSseTool.events[2].choices[0].delta.tool_calls[0].id,
      "call_1",
    );
    assert.deepEqual(rSseTool.usage, {
      source: "exact",
      prompt: 12,
      completion: 7,
    });

    const rSseNoUsage = await runner(baseUrl, "sse-no-usage", {
      model: "gpt-4o",
      messages: [{ role: "user", content: "w" }],
      stream: true,
    });
    assert.equal(rSseNoUsage.sawDone, true);
    assert.deepEqual(rSseNoUsage.usage, {
      source: "unknown",
      prompt: null,
      completion: null,
    });

    const rAbort = await runner(
      baseUrl,
      "sse-hang-for-abort",
      {
        model: "gpt-4o",
        messages: [{ role: "user", content: "a" }],
        stream: true,
      },
      { abortAfterFirstChunk: true },
    );
    assert.equal(rAbort.sawDone, false);

    results.push({
      label,
      jsonOk: true,
      jsonNoUsage: rJsonNoUsage.usage.source,
      sseToolIdFixed: rSseTool.events[2].choices[0].delta.tool_calls[0].id,
      sseNoUsage: rSseNoUsage.usage.source,
      abortDelayMs: rAbort.abortDelayMs,
    });
  }

  // Wait briefly for server socket close events to settle
  await new Promise((r) => setTimeout(r, 50));

  console.log("=== T0-3 Sandbox Golden Comparison ===");
  console.table(results);
  console.log("Mock stats:", mockStats);
  assert.equal(
    mockStats.aborts,
    2,
    "Both A and B must trigger upstream socket close on abort",
  );
  assert(
    results[0].abortDelayMs >= 450,
    "9router createStreamController adds ~500ms abort delay",
  );
  assert(
    results[1].abortDelayMs < 50,
    "Narrow adapter aborts immediately (<50ms)",
  );
  console.log("VERIFIED: T0-3 sandbox comparison passed.");
} finally {
  server.close();
}
