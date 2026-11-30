#!/usr/bin/env node
import assert from "node:assert/strict";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--") && i + 1 < argv.length) {
      const key = arg.slice(2);
      const val = Number(argv[i + 1]);
      if (!Number.isFinite(val))
        throw new Error(`Invalid numeric value for --${key}: ${argv[i + 1]}`);
      out[key] = val;
      i++;
    }
  }
  return out;
}

const overrides = parseArgs(process.argv.slice(2));

const load = {
  users: overrides.users ?? 30,
  reqPerUserPerDay: overrides.reqPerUserPerDay ?? 100,
  days: overrides.days ?? 30,
  decryptsPerRequest: overrides.decryptsPerRequest ?? 1, // 1 = decrypt per inference without DEK cache
  adminKmsCalls: overrides.adminKmsCalls ?? 1000,
  billedKmsRotations: overrides.billedKmsRotations ?? 0,
  journalMarkersPerMonth: overrides.journalMarkersPerMonth ?? 5000,
  journalReadsPerMonth: overrides.journalReadsPerMonth ?? 10000,
  backupAvgGb: overrides.backupAvgGb ?? 15, // 30 daily snapshots * ~0.5 GB compressed
  egressGb: overrides.egressGb ?? 25, // Pilot SSE/API egress (within 3 TB Lightsail allowance)
  emailsPerMonth: overrides.emailsPerMonth ?? 300,
  vatRate: overrides.vatRate ?? 0.1, // 10% estimated VAT sensitivity on AWS USD bill
  budgetCapUsd: 20,
};

const totalRequests = load.users * load.reqPerUserPerDay * load.days;
const totalKmsCalls =
  totalRequests * load.decryptsPerRequest + load.adminKmsCalls;
const billableKmsCalls = Math.max(0, totalKmsCalls - 20000); // 20,000 free tier/month
const kmsRequestUsd = (billableKmsCalls / 10000) * 0.03;
assert(
  [0, 1, 2].includes(load.billedKmsRotations),
  "Use 0, 1 or 2 billed KMS rotations",
);
const kmsKeyUsd = 1.0 + load.billedKmsRotations;

const s3StorageUsd = load.backupAvgGb * 0.025;
const totalS3Puts = 2 * load.journalMarkersPerMonth + load.days;
const s3PutUsd = (totalS3Puts / 1000) * 0.005;
const s3GetUsd = (load.journalReadsPerMonth / 1000) * 0.0004;
const s3EgressUsd = Math.max(0, load.egressGb - 100) * 0.12; // 100 GB global free tier from AWS S3

const sesEmailUsd = (load.emailsPerMonth / 1000) * 0.16; // Essentials default in ap-southeast-1
const domainUsd = 11.17 / 12; // Cloudflare .com amortized 30 days

function summarizeConfig(
  name,
  computeUsd,
  dbUsd,
  vpsTransferIncludedGb,
  dbTransferIncludedGb,
) {
  const vpsOverageGb = Math.max(0, load.egressGb - vpsTransferIncludedGb);
  const vpsOverageUsd = vpsOverageGb * 0.12;
  const dbOverageGb =
    dbUsd > 0 ? Math.max(0, load.egressGb * 0.2 - dbTransferIncludedGb) : 0;
  const dbOverageUsd = dbOverageGb * 0.12;

  const awsPreTaxUsd =
    computeUsd +
    dbUsd +
    vpsOverageUsd +
    dbOverageUsd +
    kmsKeyUsd +
    kmsRequestUsd +
    s3StorageUsd +
    s3PutUsd +
    s3GetUsd +
    s3EgressUsd +
    sesEmailUsd;
  const vatUsd = awsPreTaxUsd * load.vatRate;
  const totalUsd = awsPreTaxUsd + vatUsd + domainUsd;
  const headroomUsd = load.budgetCapUsd - totalUsd;

  return {
    name,
    computeUsd,
    dbUsd,
    vpsOverageUsd,
    kmsKeyUsd,
    kmsRequestUsd,
    s3TotalUsd: s3StorageUsd + s3PutUsd + s3GetUsd + s3EgressUsd,
    sesEmailUsd,
    domainUsd,
    awsPreTaxUsd,
    vatUsd,
    totalUsd,
    headroomUsd,
    withinBudget: headroomUsd >= 0,
  };
}

// Config A: Lightsail 2 GB IPv4 ($12) + co-located PostgreSQL ($0 extra)
const configA = summarizeConfig(
  "Config A (Lightsail 2GB + Co-located PG17)",
  12.0,
  0.0,
  3000,
  0,
);
// Config B: Lightsail 2 GB IPv4 ($12) + Lightsail Managed PostgreSQL 1GB Standard ($15)
const configB = summarizeConfig(
  "Config B (Lightsail 2GB + Managed PG 1GB)",
  12.0,
  15.0,
  3000,
  100,
);
// Config B-min: Lightsail 1 GB IPv4 ($7) + Lightsail Managed PostgreSQL 1GB Standard ($15)
const configBMin = summarizeConfig(
  "Config B-min (Lightsail 1GB + Managed PG 1GB)",
  7.0,
  15.0,
  2000,
  100,
);

console.log(
  "=== T0-2 Pilot 30-Day Budget Calculator (Singapore ap-southeast-1) ===",
);
console.log(
  "Load assumptions:",
  JSON.stringify({ ...load, totalRequests, totalKmsCalls, totalS3Puts }),
);
console.log("");

for (const c of [configA, configB, configBMin]) {
  console.log(
    `${c.name}: preTax=$${c.awsPreTaxUsd.toFixed(2)} + VAT=$${c.vatUsd.toFixed(2)} + domain=$${c.domainUsd.toFixed(2)} => TOTAL=$${c.totalUsd.toFixed(2)} | headroom=$${c.headroomUsd.toFixed(2)} | <=$20: ${c.withinBudget}`,
  );
}

if (process.argv.length === 2) {
  assert.equal(
    configA.withinBudget,
    true,
    "Baseline Config A must fit within $20/30d",
  );
  assert.equal(
    configB.withinBudget,
    false,
    "Config B with Managed DB exceeds $20/30d",
  );
  assert.equal(
    configBMin.withinBudget,
    false,
    "Even 1GB VPS + Managed DB exceeds $20/30d",
  );
}
