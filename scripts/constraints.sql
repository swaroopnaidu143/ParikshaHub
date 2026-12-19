\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  INSERT INTO "Slot"(id, district, centre, shift, capacity) VALUES ('verify-constraints', 'Synthetic', 'Synthetic constraint fixture', 'Day 1 AM', 1);
  INSERT INTO "Seat"(id, "candidateId", "slotId", number, "cardVersion")
    VALUES ('00000000-0000-4000-8000-000000000001', 'constraint-a', 'verify-constraints', 1, 1);
  BEGIN
    INSERT INTO "Seat"(id, "candidateId", "slotId", number, "cardVersion")
      VALUES ('00000000-0000-4000-8000-000000000002', 'constraint-b', 'verify-constraints', 2, 1);
    RAISE EXCEPTION 'Capacity write was incorrectly accepted' USING ERRCODE = 'P1001';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%capacity%' AND SQLERRM NOT LIKE '%active slot%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO "Seat"(id, "candidateId", "slotId", number, "cardVersion")
      VALUES ('00000000-0000-4000-8000-000000000003', 'constraint-b', 'verify-constraints', 1, 1);
    RAISE EXCEPTION 'Duplicate occupied seat was accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  INSERT INTO "Slot"(id, district, centre, shift, capacity) VALUES ('verify-constraints-other', 'Synthetic', 'Synthetic second constraint fixture', 'Day 1 AM', 1);
  BEGIN
    INSERT INTO "Seat"(id, "candidateId", "slotId", number, "cardVersion")
      VALUES ('00000000-0000-4000-8000-000000000004', 'constraint-a', 'verify-constraints-other', 1, 2);
    RAISE EXCEPTION 'Same candidate has two active seats';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;
ROLLBACK;
SELECT 'PASS direct database rejected capacity, duplicate seat and duplicate candidate violations' AS evidence;
