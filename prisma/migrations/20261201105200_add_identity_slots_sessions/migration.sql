-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "email_verified_at" TIMESTAMP(3),
ADD COLUMN     "github_created_at" TIMESTAMP(3),
ADD COLUMN     "github_id" TEXT,
ADD COLUMN     "github_id_hmac" TEXT,
ADD COLUMN     "recovery_email" TEXT;

-- CreateTable
CREATE TABLE "pilot_control" (
    "id" TEXT NOT NULL,
    "cap" INTEGER NOT NULL DEFAULT 30,
    "allocated_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pilot_control_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pilot_slots" (
    "id" TEXT NOT NULL,
    "slot_number" INTEGER NOT NULL,
    "operation_id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "github_id_hmac" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "journal_seq" INTEGER,
    "journal_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pilot_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oauth_flows" (
    "id" TEXT NOT NULL,
    "state_digest" TEXT NOT NULL,
    "flow_cookie_digest" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "code_verifier" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_flows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "owner_sessions" (
    "id" TEXT NOT NULL,
    "token_digest" TEXT NOT NULL,
    "csrf_token" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "epoch" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "owner_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pilot_slots_slot_number_key" ON "pilot_slots"("slot_number");

-- CreateIndex
CREATE UNIQUE INDEX "pilot_slots_operation_id_key" ON "pilot_slots"("operation_id");

-- CreateIndex
CREATE UNIQUE INDEX "pilot_slots_tenant_id_key" ON "pilot_slots"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pilot_slots_github_id_hmac_key" ON "pilot_slots"("github_id_hmac");

-- CreateIndex
CREATE INDEX "pilot_slots_status_idx" ON "pilot_slots"("status");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_flows_state_digest_key" ON "oauth_flows"("state_digest");

-- CreateIndex
CREATE INDEX "oauth_flows_expires_at_idx" ON "oauth_flows"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "owner_sessions_token_digest_key" ON "owner_sessions"("token_digest");

-- CreateIndex
CREATE INDEX "owner_sessions_tenant_id_epoch_idx" ON "owner_sessions"("tenant_id", "epoch");

-- CreateIndex
CREATE INDEX "owner_sessions_expires_at_idx" ON "owner_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_github_id_key" ON "tenants"("github_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenants_github_id_hmac_key" ON "tenants"("github_id_hmac");

-- AddForeignKey
ALTER TABLE "pilot_slots" ADD CONSTRAINT "pilot_slots_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_sessions" ADD CONSTRAINT "owner_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

