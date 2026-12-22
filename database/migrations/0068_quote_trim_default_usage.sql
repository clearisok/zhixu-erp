-- A reusable per-garment quantity. Existing materials have no recorded default.
ALTER TABLE quote_master_trims
  ADD COLUMN default_usage NUMERIC CHECK (default_usage IS NULL OR default_usage >= 0);
