-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "MigrationProbe" (
    "id" TEXT NOT NULL,

    CONSTRAINT "MigrationProbe_pkey" PRIMARY KEY ("id")
);
