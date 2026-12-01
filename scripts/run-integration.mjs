import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rawArgs = process.argv.slice(2).filter((a) => a !== "--");
const testFiles =
  rawArgs.length > 0
    ? rawArgs
    : fs
        .readdirSync(path.join(process.cwd(), "tests", "integration"))
        .filter((f) => f.endsWith(".test.ts"))
        .sort()
        .map((f) => path.join("tests", "integration", f));

if (testFiles.length === 0) {
  console.error("No integration test files found.");
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ["--import", "tsx", "--test", "--test-concurrency=1", ...testFiles],
  { stdio: "inherit" },
);

process.exit(result.status ?? 1);
