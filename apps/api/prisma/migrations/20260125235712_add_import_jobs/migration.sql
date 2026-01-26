-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('pending', 'downloading', 'extracting', 'loading', 'cleanup', 'completed', 'failed', 'cancelled');

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "handler_type" TEXT NOT NULL,
    "status" "ImportJobStatus" NOT NULL DEFAULT 'pending',
    "current_phase" TEXT,
    "current_file" TEXT,
    "total_files" INTEGER NOT NULL DEFAULT 0,
    "processed_files" INTEGER NOT NULL DEFAULT 0,
    "total_rows" BIGINT NOT NULL DEFAULT 0,
    "processed_rows" BIGINT NOT NULL DEFAULT 0,
    "config" JSONB,
    "metadata" JSONB,
    "download_path" TEXT,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "created_by_id" UUID NOT NULL,
    "run_id" BIGINT,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "import_jobs_handler_type_idx" ON "import_jobs"("handler_type");

-- CreateIndex
CREATE INDEX "import_jobs_status_idx" ON "import_jobs"("status");

-- CreateIndex
CREATE INDEX "import_jobs_created_by_id_idx" ON "import_jobs"("created_by_id");

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
