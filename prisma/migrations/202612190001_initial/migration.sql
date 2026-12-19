CREATE TABLE "Record" (
    "namespace" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL CHECK ("version" > 0),
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("namespace", "id")
);

CREATE TABLE "Outbox" (
    "id" UUID PRIMARY KEY,
    "sequence" BIGSERIAL NOT NULL UNIQUE,
    "envelope" JSONB NOT NULL,
    "publishedAt" TIMESTAMPTZ(3)
);
CREATE INDEX "Outbox_publishedAt_sequence_idx" ON "Outbox" ("publishedAt", "sequence");

CREATE TABLE "Inbox" (
    "consumer" TEXT NOT NULL,
    "eventId" UUID NOT NULL,
    "processedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("consumer", "eventId")
);

CREATE TABLE "Slot" (
    "id" TEXT PRIMARY KEY,
    "district" TEXT NOT NULL,
    "centre" TEXT NOT NULL,
    "shift" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL CHECK ("capacity" > 0),
    "closed" BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE ("centre", "shift")
);

CREATE TABLE "Seat" (
    "id" UUID PRIMARY KEY,
    "candidateId" TEXT NOT NULL,
    "slotId" TEXT NOT NULL REFERENCES "Slot"("id"),
    "number" INTEGER NOT NULL CHECK ("number" > 0),
    "active" BOOLEAN NOT NULL DEFAULT TRUE,
    "cardVersion" INTEGER NOT NULL CHECK ("cardVersion" > 0),
    "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Seat_active_candidate" ON "Seat" ("candidateId") WHERE "active";
CREATE UNIQUE INDEX "Seat_active_slot_number" ON "Seat" ("slotId", "number") WHERE "active";
CREATE UNIQUE INDEX "Seat_candidate_card_version" ON "Seat" ("candidateId", "cardVersion");

CREATE FUNCTION enforce_slot_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE slot_capacity integer;
DECLARE slot_closed boolean;
BEGIN
    SELECT capacity, closed INTO slot_capacity, slot_closed FROM "Slot" WHERE id = NEW."slotId" FOR UPDATE;
    IF NEW.active AND (slot_closed OR NEW.number > slot_capacity) THEN
      RAISE EXCEPTION 'Seat outside active slot capacity';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "Seat_guard" BEFORE INSERT OR UPDATE ON "Seat"
  FOR EACH ROW EXECUTE FUNCTION enforce_slot_capacity();

CREATE FUNCTION protect_slot_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Seat" WHERE "slotId" = NEW.id AND active AND (NEW.closed OR number > NEW.capacity)) THEN
      RAISE EXCEPTION 'Active seats prevent slot change';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "Slot_guard" BEFORE UPDATE ON "Slot"
  FOR EACH ROW EXECUTE FUNCTION protect_slot_capacity();

CREATE TABLE "Score" (
    "candidateId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "sheetId" TEXT NOT NULL,
    "imageKey" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL CHECK ("keyVersion" > 0),
    "rawQuarters" INTEGER NOT NULL,
    "wrong" INTEGER NOT NULL CHECK ("wrong" >= 0),
    "normalCents" INTEGER NOT NULL,
    PRIMARY KEY ("candidateId", "runId"),
    UNIQUE ("sheetId", "runId")
);
