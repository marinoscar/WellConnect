-- Revert PDQ date columns back to date type
-- The DuckDB service will now transform DD-MON-YY format during INSERT

-- pdq_raw.gp_date_range_cycle
ALTER TABLE pdq_raw.gp_date_range_cycle
  ALTER COLUMN gas_extract_date TYPE date USING NULL,
  ALTER COLUMN oil_extract_date TYPE date USING NULL;

-- pdq_raw.og_field_dw
ALTER TABLE pdq_raw.og_field_dw
  ALTER COLUMN o_rescind_dt TYPE date USING NULL,
  ALTER COLUMN o_discovery_dt TYPE date USING NULL,
  ALTER COLUMN g_discovery_dt TYPE date USING NULL,
  ALTER COLUMN create_dt TYPE date USING NULL,
  ALTER COLUMN modify_dt TYPE date USING NULL;

-- pdq_raw.og_operator_dw
ALTER TABLE pdq_raw.og_operator_dw
  ALTER COLUMN efile_effective_dt TYPE date USING NULL,
  ALTER COLUMN create_dt TYPE date USING NULL,
  ALTER COLUMN modify_dt TYPE date USING NULL;

-- core.dim_field
ALTER TABLE core.dim_field
  ALTER COLUMN o_rescind_dt TYPE date USING NULL,
  ALTER COLUMN o_discovery_dt TYPE date USING NULL,
  ALTER COLUMN g_discovery_dt TYPE date USING NULL;

-- core.dim_operator
ALTER TABLE core.dim_operator
  ALTER COLUMN efile_effective_dt TYPE date USING NULL;
