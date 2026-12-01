-- CreateTable
CREATE TABLE "service_state" (
    "id" TEXT NOT NULL,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "last_journal_seq" INTEGER NOT NULL DEFAULT 0,
    "last_journal_hash" TEXT NOT NULL DEFAULT 'GENESIS',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_state_pkey" PRIMARY KEY ("id")
);
