-- CreateTable
CREATE TABLE "recovery_challenges" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "proof_digest" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "email_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "operation_id" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recovery_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recovery_email_quotas" (
    "email_hash" TEXT NOT NULL,
    "last_reserved_at" TIMESTAMP(3),
    "window_start" TIMESTAMP(3) NOT NULL,
    "window_count" INTEGER NOT NULL DEFAULT 0,
    "sent_last_at" TIMESTAMP(3),
    "sent_window_start" TIMESTAMP(3),
    "sent_window_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recovery_email_quotas_pkey" PRIMARY KEY ("email_hash")
);

-- CreateTable
CREATE TABLE "recovery_ip_buckets" (
    "ip_hash" TEXT NOT NULL,
    "window_start" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recovery_ip_buckets_pkey" PRIMARY KEY ("ip_hash")
);

-- CreateIndex
CREATE UNIQUE INDEX "recovery_challenges_proof_digest_key" ON "recovery_challenges"("proof_digest");

-- CreateIndex
CREATE UNIQUE INDEX "recovery_challenges_operation_id_key" ON "recovery_challenges"("operation_id");

-- CreateIndex
CREATE INDEX "recovery_challenges_tenant_id_status_idx" ON "recovery_challenges"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "recovery_challenges_email_hash_created_at_idx" ON "recovery_challenges"("email_hash", "created_at");

-- AddForeignKey
ALTER TABLE "recovery_challenges" ADD CONSTRAINT "recovery_challenges_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
