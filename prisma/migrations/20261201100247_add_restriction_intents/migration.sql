-- CreateTable
CREATE TABLE "policy_scopes" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "object_type" TEXT NOT NULL,
    "object_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "policy_version" INTEGER NOT NULL DEFAULT 1,
    "min_policy_version" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restriction_intents" (
    "id" TEXT NOT NULL,
    "operation_id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "kind" TEXT NOT NULL,
    "object_type" TEXT NOT NULL,
    "object_id" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "min_version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "journal_seq" INTEGER,
    "journal_hash" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "restriction_intents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "policy_scopes_tenant_id_object_type_object_id_key" ON "policy_scopes"("tenant_id", "object_type", "object_id");

-- CreateIndex
CREATE UNIQUE INDEX "restriction_intents_operation_id_key" ON "restriction_intents"("operation_id");

-- CreateIndex
CREATE INDEX "restriction_intents_status_created_at_idx" ON "restriction_intents"("status", "created_at");

-- CreateIndex
CREATE INDEX "restriction_intents_tenant_id_object_type_object_id_status_idx" ON "restriction_intents"("tenant_id", "object_type", "object_id", "status");

-- AddForeignKey
ALTER TABLE "policy_scopes" ADD CONSTRAINT "policy_scopes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restriction_intents" ADD CONSTRAINT "restriction_intents_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
