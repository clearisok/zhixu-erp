-- Additive only. Does not activate workers, replay jobs, clean evidence or alter
-- existing material snapshots. Historical failures remain explicitly unknown.
CREATE TABLE ainuoke_capture_protocol_evidence (
 attempt_id UUID PRIMARY KEY REFERENCES ainuoke_sync_capture_attempts(id),
 source_key TEXT NOT NULL REFERENCES ainuoke_source_profiles(source_key),
 evidence JSONB NOT NULL CHECK(jsonb_typeof(evidence)='object'),
 evidence_hash TEXT NOT NULL CHECK(evidence_hash ~ '^[0-9a-f]{64}$'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(octet_length(evidence::text)<=40000000)
);
CREATE TABLE ainuoke_sync_failure_evidence (
 job_id UUID PRIMARY KEY REFERENCES ainuoke_sync_jobs(id),
 attempt_id UUID REFERENCES ainuoke_sync_capture_attempts(id),
 batch_id UUID, source_key TEXT NOT NULL REFERENCES ainuoke_source_profiles(source_key),
 sales_contract_no TEXT NOT NULL, failure JSONB NOT NULL,
 retry_number SMALLINT NOT NULL CHECK(retry_number BETWEEN 0 AND 2),
 pause_triggered BOOLEAN NOT NULL, pause_basis TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(jsonb_typeof(failure)='object' AND failure->>'schemaVersion'='ainuoke-sync-failure.v1'),
 CHECK((pause_basis IS NOT NULL)=pause_triggered)
);
CREATE FUNCTION immutable_ainuoke_failure_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'failure evidence is append only' USING ERRCODE='23514'; END; $$;
CREATE TRIGGER capture_protocol_immutable BEFORE UPDATE OR DELETE ON ainuoke_capture_protocol_evidence
 FOR EACH ROW EXECUTE FUNCTION immutable_ainuoke_failure_evidence();
CREATE TRIGGER sync_failure_immutable BEFORE UPDATE OR DELETE ON ainuoke_sync_failure_evidence
 FOR EACH ROW EXECUTE FUNCTION immutable_ainuoke_failure_evidence();
ALTER TABLE ainuoke_contract_sync_state ADD COLUMN quarantined_job_id UUID REFERENCES ainuoke_sync_jobs(id);
-- No retention/maintenance grants: evidence is retained until an explicit,
-- separately authorized policy. No public/browser table grants are introduced.
