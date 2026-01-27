-- Fix PDQ date columns to varchar
-- The DSV files use Oracle DD-MON-YY format (e.g., "16-DEC-25") which PostgreSQL
-- doesn't recognize. Change these columns to varchar to preserve the original format.

-- pdq_raw.gp_date_range_cycle
ALTER TABLE pdq_raw.gp_date_range_cycle
  ALTER COLUMN gas_extract_date TYPE varchar(20),
  ALTER COLUMN oil_extract_date TYPE varchar(20);

-- pdq_raw.og_field_dw
ALTER TABLE pdq_raw.og_field_dw
  ALTER COLUMN o_rescind_dt TYPE varchar(20),
  ALTER COLUMN o_discovery_dt TYPE varchar(20),
  ALTER COLUMN g_discovery_dt TYPE varchar(20),
  ALTER COLUMN create_dt TYPE varchar(20),
  ALTER COLUMN modify_dt TYPE varchar(20);

-- pdq_raw.og_operator_dw
ALTER TABLE pdq_raw.og_operator_dw
  ALTER COLUMN efile_effective_dt TYPE varchar(20),
  ALTER COLUMN create_dt TYPE varchar(20),
  ALTER COLUMN modify_dt TYPE varchar(20);

-- core.dim_field
ALTER TABLE core.dim_field
  ALTER COLUMN o_rescind_dt TYPE varchar(20),
  ALTER COLUMN o_discovery_dt TYPE varchar(20),
  ALTER COLUMN g_discovery_dt TYPE varchar(20);

-- core.dim_operator
ALTER TABLE core.dim_operator
  ALTER COLUMN efile_effective_dt TYPE varchar(20);
