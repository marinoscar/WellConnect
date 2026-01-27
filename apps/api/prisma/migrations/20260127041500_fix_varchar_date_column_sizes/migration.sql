-- Fix varchar date column sizes to varchar(20)
-- These columns contain Oracle DD-MON-YY format dates stored as strings

-- pdq_raw.og_operator_dw
ALTER TABLE pdq_raw.og_operator_dw
  ALTER COLUMN p5_last_filed_dt TYPE varchar(20);

-- pdq_raw.og_well_completion
ALTER TABLE pdq_raw.og_well_completion
  ALTER COLUMN wellbore_shutin_dt TYPE varchar(20),
  ALTER COLUMN well_shutin_dt TYPE varchar(20);

-- core.dim_operator
ALTER TABLE core.dim_operator
  ALTER COLUMN p5_last_filed_dt TYPE varchar(20);

-- core.dim_well_completion
ALTER TABLE core.dim_well_completion
  ALTER COLUMN wellbore_shutin_dt TYPE varchar(20),
  ALTER COLUMN well_shutin_dt TYPE varchar(20);
