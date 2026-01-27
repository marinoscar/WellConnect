-- Add surrogate auto-increment primary keys to all pdq_raw tables
-- This allows preserving duplicate rows from source data for data quality analysis
-- Natural key columns are converted to non-unique indexes

-- 1. pdq_raw.gp_county
ALTER TABLE pdq_raw.gp_county DROP CONSTRAINT gp_county_pkey;
ALTER TABLE pdq_raw.gp_county ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_gp_county_natural_key ON pdq_raw.gp_county (run_id, county_no);

-- 2. pdq_raw.gp_date_range_cycle
ALTER TABLE pdq_raw.gp_date_range_cycle DROP CONSTRAINT gp_date_range_cycle_pkey;
ALTER TABLE pdq_raw.gp_date_range_cycle ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_gp_date_range_cycle_natural_key ON pdq_raw.gp_date_range_cycle (run_id);

-- 3. pdq_raw.gp_district
ALTER TABLE pdq_raw.gp_district DROP CONSTRAINT gp_district_pkey;
ALTER TABLE pdq_raw.gp_district ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_gp_district_natural_key ON pdq_raw.gp_district (run_id, district_no);

-- 4. pdq_raw.og_county_cycle
ALTER TABLE pdq_raw.og_county_cycle DROP CONSTRAINT og_county_cycle_pkey;
ALTER TABLE pdq_raw.og_county_cycle ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_county_cycle_natural_key ON pdq_raw.og_county_cycle (run_id, county_no, cycle_year_month, oil_gas_code);

-- 5. pdq_raw.og_county_lease_cycle
ALTER TABLE pdq_raw.og_county_lease_cycle DROP CONSTRAINT og_county_lease_cycle_pkey;
ALTER TABLE pdq_raw.og_county_lease_cycle ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_county_lease_cycle_natural_key ON pdq_raw.og_county_lease_cycle (run_id, oil_gas_code, district_no, lease_no, county_no, cycle_year, cycle_month);

-- 6. pdq_raw.og_district_cycle
ALTER TABLE pdq_raw.og_district_cycle DROP CONSTRAINT og_district_cycle_pkey;
ALTER TABLE pdq_raw.og_district_cycle ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_district_cycle_natural_key ON pdq_raw.og_district_cycle (run_id, district_no, cycle_year, cycle_month);

-- 7. pdq_raw.og_field_cycle
ALTER TABLE pdq_raw.og_field_cycle DROP CONSTRAINT og_field_cycle_pkey;
ALTER TABLE pdq_raw.og_field_cycle ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_field_cycle_natural_key ON pdq_raw.og_field_cycle (run_id, field_no, district_no, cycle_year, cycle_month);

-- 8. pdq_raw.og_field_dw
ALTER TABLE pdq_raw.og_field_dw DROP CONSTRAINT og_field_dw_pkey;
ALTER TABLE pdq_raw.og_field_dw ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_field_dw_natural_key ON pdq_raw.og_field_dw (run_id, field_no);

-- 9. pdq_raw.og_lease_cycle
ALTER TABLE pdq_raw.og_lease_cycle DROP CONSTRAINT og_lease_cycle_pkey;
ALTER TABLE pdq_raw.og_lease_cycle ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_lease_cycle_natural_key ON pdq_raw.og_lease_cycle (run_id, oil_gas_code, district_no, lease_no, cycle_year_month);

-- 10. pdq_raw.og_lease_cycle_disp
ALTER TABLE pdq_raw.og_lease_cycle_disp DROP CONSTRAINT og_lease_cycle_disp_pkey;
ALTER TABLE pdq_raw.og_lease_cycle_disp ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_lease_cycle_disp_natural_key ON pdq_raw.og_lease_cycle_disp (run_id, oil_gas_code, district_no, lease_no, cycle_year, cycle_month);

-- 11. pdq_raw.og_operator_cycle
ALTER TABLE pdq_raw.og_operator_cycle DROP CONSTRAINT og_operator_cycle_pkey;
ALTER TABLE pdq_raw.og_operator_cycle ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_operator_cycle_natural_key ON pdq_raw.og_operator_cycle (run_id, operator_no, cycle_year, cycle_month);

-- 12. pdq_raw.og_operator_dw
ALTER TABLE pdq_raw.og_operator_dw DROP CONSTRAINT og_operator_dw_pkey;
ALTER TABLE pdq_raw.og_operator_dw ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_operator_dw_natural_key ON pdq_raw.og_operator_dw (run_id, operator_no);

-- 13. pdq_raw.og_regulatory_lease_dw
ALTER TABLE pdq_raw.og_regulatory_lease_dw DROP CONSTRAINT og_regulatory_lease_dw_pkey;
ALTER TABLE pdq_raw.og_regulatory_lease_dw ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_regulatory_lease_dw_natural_key ON pdq_raw.og_regulatory_lease_dw (run_id, oil_gas_code, district_no, lease_no);

-- 14. pdq_raw.og_summary_master_large
ALTER TABLE pdq_raw.og_summary_master_large DROP CONSTRAINT og_summary_master_large_pkey;
ALTER TABLE pdq_raw.og_summary_master_large ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_summary_master_large_natural_key ON pdq_raw.og_summary_master_large (run_id, oil_gas_code, district_no, lease_no, operator_no, field_no);

-- 15. pdq_raw.og_summary_onshore_lease
ALTER TABLE pdq_raw.og_summary_onshore_lease DROP CONSTRAINT og_summary_onshore_lease_pkey;
ALTER TABLE pdq_raw.og_summary_onshore_lease ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_summary_onshore_lease_natural_key ON pdq_raw.og_summary_onshore_lease (run_id, oil_gas_code, district_no, lease_no, operator_no, field_no);

-- 16. pdq_raw.og_well_completion
ALTER TABLE pdq_raw.og_well_completion DROP CONSTRAINT og_well_completion_pkey;
ALTER TABLE pdq_raw.og_well_completion ADD COLUMN id BIGSERIAL PRIMARY KEY;
CREATE INDEX ix_pdq_raw_og_well_completion_natural_key ON pdq_raw.og_well_completion (run_id, oil_gas_code, district_no, lease_no, well_no, api_county_code, api_unique_no);
