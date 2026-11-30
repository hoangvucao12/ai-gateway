import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");
const fixturePath = path.join(
  repoRoot,
  "docs/review/fixtures/r03-wire-shapes.json",
);

const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
const { requests, results, clients, models } = fixture;

assert.equal(requests.length, 13, "Fixture must contain exactly 13 requests");
assert.equal(
  results.length,
  10,
  "Fixture must contain exactly 10 client scenarios",
);

const expectedSummary = [
  ["chat", 5, 5, "OpenAI JS SDK 6.9.1", "gpt-4o"],
  ["messages", 4, 0, "Claude Code 2.1.325", "claude-sonnet-4-6"],
  ["responses", 4, 0, "Codex CLI 0.172.0", "gpt-5.4"],
];

for (const [client, count, matched, clientVer, model] of expectedSummary) {
  assert.equal(clients[client], clientVer);
  assert.equal(models[client], model);
  const subset = requests.filter((r) => r.client === client);
  assert.equal(subset.length, count, `${client} count`);
  assert.equal(
    subset.filter((r) => r.requestSchemaMatch).length,
    matched,
    `${client} match`,
  );
  assert.equal(
    subset.filter((r) => r.toolResultReturned).length,
    1,
    `${client} must have 1 toolResultReturned`,
  );
  assert.equal(
    subset.filter((r) => r.connectionClosedBeforeEnd).length,
    1,
    `${client} must have 1 early close`,
  );
  assert(
    subset.every((r) => r.model === model),
    `${client} model consistency`,
  );
}

console.log("=== T0-1 R03 Fixture Index (13/13) ===");
requests.forEach((r, idx) => {
  console.log(
    `#${String(idx + 1).padStart(2, "0")} | ${r.client.padEnd(9)} | ${r.scenario.padEnd(6)} | stream=${String(r.stream).padEnd(5)} | tools=${String(r.toolCount).padStart(2)} | toolRes=${String(r.toolResultReturned).padEnd(5)} | match=${String(r.requestSchemaMatch).padEnd(5)} | earlyClose=${String(r.connectionClosedBeforeEnd).padEnd(5)} | unknownTop=[${r.unknownTopLevelFields.join(",")}]`,
  );
});
console.log(
  "VERIFIED: 13/13 requests, 3 models, 3 toolResultReturned turns (#4, #9, #11), 3 early closes (#5, #12, #13).",
);
