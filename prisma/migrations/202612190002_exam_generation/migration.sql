CREATE FUNCTION track_examination_inputs() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ns text;
BEGIN
  IF TG_OP = 'DELETE' THEN ns := OLD.namespace; ELSE ns := NEW.namespace; END IF;
  IF ns IN ('roster', 'attendance', 'accepted', 'sheet', 'missing', 'key') THEN
    IF EXISTS (SELECT 1 FROM "Record" WHERE namespace = 'publication-lock' AND id = 'active') THEN
      RAISE EXCEPTION 'Scoring inputs are sealed by a publication in progress';
    END IF;
    INSERT INTO "Record" (namespace, id, version, data)
      VALUES ('generation', 'inputs', 1, '{}')
      ON CONFLICT (namespace, id) DO UPDATE SET version = "Record".version + 1;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

CREATE TRIGGER "Track_exam_inputs" BEFORE INSERT OR UPDATE OR DELETE ON "Record"
  FOR EACH ROW EXECUTE FUNCTION track_examination_inputs();

CREATE FUNCTION protect_immutable_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.namespace IN ('release', 'selection-history', 'normalisation', 'run', 'key', 'snapshot')
     OR OLD.namespace LIKE 'result:%' THEN
    RAISE EXCEPTION 'Immutable record cannot be altered';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE TRIGGER "Protect_immutable_record" BEFORE UPDATE OR DELETE ON "Record"
  FOR EACH ROW EXECUTE FUNCTION protect_immutable_record();

CREATE INDEX "Record_delivery_next_idx" ON "Record" (((data->>'nextAt')::bigint), id)
  WHERE namespace = 'delivery' AND data->>'status' = 'queued';
