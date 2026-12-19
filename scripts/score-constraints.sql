\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  INSERT INTO "Score"("candidateId","runId","sheetId","imageKey","keyVersion","rawQuarters","wrong","normalCents")
    VALUES ('constraint-a','constraint-run','constraint-sheet','synthetic/no-object',1,4,0,100);
  BEGIN
    INSERT INTO "Score"("candidateId","runId","sheetId","imageKey","keyVersion","rawQuarters","wrong","normalCents")
      VALUES ('constraint-b','constraint-run','constraint-sheet','synthetic/no-object',1,4,0,100);
    RAISE EXCEPTION 'Duplicate source sheet and scoring run were accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;
ROLLBACK;
SELECT 'PASS direct database rejected duplicate sheet scoring for one version' AS evidence;
