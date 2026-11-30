import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const project = `rouca-smoke-${randomUUID()}`;
const fixture = "tests/fixtures/prisma/prisma.config.ts";
const composeEnv = { ...process.env, ROUCA_DB_PORT: "0" };

function run(command, args, env = composeEnv) {
  return execFileSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

const context = run("docker", ["context", "show"]);
const endpoint = run("docker", [
  "context",
  "inspect",
  context,
  "--format",
  "{{.Endpoints.docker.Host}}",
]);
assert.match(endpoint, /^(?:unix|npipe):\/\//, "Docker context phải là local");

function compose(...args) {
  return run("docker", [
    "--context",
    context,
    "compose",
    "--env-file",
    ".env.example",
    "-f",
    "compose.yaml",
    "-p",
    project,
    ...args,
  ]);
}

function sql(query) {
  return compose(
    "exec",
    "-T",
    "db",
    "psql",
    "-U",
    "rouca",
    "-d",
    "rouca_dev",
    "-At",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    query,
  );
}

try {
  compose("up", "-d", "--wait", "--wait-timeout", "60", "db");
  const address = compose("port", "db", "5432");
  assert.match(address, /^127\.0\.0\.1:[1-9]\d*$/);
  const env = {
    ...composeEnv,
    ROUCA_SMOKE_DATABASE_URL: `postgresql://rouca:rouca_local_only@${address}/rouca_dev?schema=public`,
  };
  const prisma = (...args) =>
    run(
      process.execPath,
      [
        "node_modules/prisma/build/index.js",
        "migrate",
        ...args,
        "--config",
        fixture,
      ],
      env,
    );

  assert.equal(
    sql("SELECT to_regclass('public._prisma_migrations') IS NULL"),
    "t",
  );
  console.log(prisma("deploy"));
  sql(`INSERT INTO "MigrationProbe" (id) VALUES ('probe')`);
  console.log(prisma("deploy"));
  console.log(prisma("status"));
  assert.equal(sql(`SELECT id FROM "MigrationProbe"`), "probe");
  assert.equal(
    sql(`SELECT migration_name FROM "_prisma_migrations"
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`),
    "20261130000000_migration_probe",
  );
  console.log(
    "Migration smoke OK: clean database, replay, retained data and migration history.",
  );
} finally {
  compose("down", "--volumes");
}
