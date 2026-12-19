ALTER TABLE "Inbox"
  ADD COLUMN "eventType" TEXT,
  ADD COLUMN "producer" TEXT,
  ADD COLUMN "aggregateId" TEXT,
  ADD COLUMN "correlationId" TEXT;

CREATE INDEX "Inbox_correlationId_processedAt_idx" ON "Inbox" ("correlationId", "processedAt");
