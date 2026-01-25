-- run (Texas RRC PDQ dump) - PostgreSQL schema
-- Source: "Production Data Query Dump" user manual (PDQ_DSV.zip / *.dsv) from RRC.
-- Notes:
--  - pdq_raw tables mirror the dump columns 1:1, plus ingestion metadata and row_hash.
--  - Core tables provide a conformed model for analytics + "current-state" change detection.
--  - row_hash is used to decide INSERT/UPDATE (hash changed) and DELETE (row missing in latest run).
--  - All timestamps are stored as timestamptz; all "YYYYMM" fields are stored as char(6) as in source.

-- ==============================
-- 0) Extensions + helper function
-- ==============================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS run;
CREATE SCHEMA IF NOT EXISTS pdq_raw;
CREATE SCHEMA IF NOT EXISTS core;

-- Stable, deterministic hash helper (SHA-256 hex).
-- Usage: run.row_hash(v1::text, v2::text, ...)
CREATE OR REPLACE FUNCTION run.row_hash(VARIADIC vals text[])
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT encode(digest(coalesce(array_to_string(vals, '¦'), ''), 'sha256'), 'hex');
$$;

-- ==============================
-- 1) Ingestion bookkeeping
-- ==============================
CREATE TABLE IF NOT EXISTS run.ingestion_run (
  run_id           bigserial PRIMARY KEY,
  source_schema    text NOT NULL,                 -- e.g., PDQ_OWNR / PDQ_CLNR
  source_zip_name  text NOT NULL DEFAULT 'PDQ_DSV.zip',
  dump_frequency   text NOT NULL DEFAULT 'Monthly',
  extracted_at     timestamptz NOT NULL DEFAULT now(),
  notes            text
);

-- Optional: track each file within a run (row counts, checksums, etc.)
CREATE TABLE IF NOT EXISTS run.ingestion_file (
  run_id         bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  file_name      text NOT NULL,
  file_sha256    text,
  row_count      bigint,
  loaded_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, file_name)
);

-- ==============================
-- 2) pdq_raw tables (mirror *.dsv)
--    Each pdq_raw table includes:
--      - run_id (FK to ingestion_run)
--      - row_hash (SHA-256 of business columns)
--      - loaded_at (timestamp)
-- ==============================

-- 2.1 GP_COUNTY
CREATE TABLE IF NOT EXISTS pdq_raw.gp_county (
  run_id                 bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  county_no              char(3) NOT NULL,
  county_fips_code       char(3),
  county_name            varchar(50),
  district_no            char(2) NOT NULL,
  district_name          char(2),
  on_shore_flag          char(1),
  onshore_assc_cnty_flag char(1),

  row_hash               text NOT NULL,
  loaded_at              timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, county_no)
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_gp_county_county_no ON pdq_raw.gp_county (county_no);
CREATE INDEX IF NOT EXISTS ix_pdq_raw_gp_county_district_no ON pdq_raw.gp_county (district_no);

-- 2.2 GP_DATE_RANGE_CYCLE
CREATE TABLE IF NOT EXISTS pdq_raw.gp_date_range_cycle (
  run_id                     bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oldest_prod_cycle_year_month  varchar(6) NOT NULL, -- OLDEST_PROD_CYCLE_YEAR_MONTH
  newest_prod_cycle_year_month  varchar(6) NOT NULL, -- NEWEST_PROD_CYCLE_YEAR_MONTH
  newest_sched_cycle_year_month varchar(6) NOT NULL, -- NEWEST_SCHED_CYCLE_YEAR_MONTH
  gas_extract_date            date,
  oil_extract_date            date,

  row_hash                    text NOT NULL,
  loaded_at                   timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id)
);

-- 2.3 GP_DISTRICT
CREATE TABLE IF NOT EXISTS pdq_raw.gp_district (
  run_id            bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  district_no       char(2) NOT NULL,
  district_name     char(2),
  office_phone_no   varchar(10),
  office_location   varchar(50),

  row_hash          text NOT NULL,
  loaded_at         timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, district_no)
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_gp_district_district_no ON pdq_raw.gp_district (district_no);

-- 2.4 OG_COUNTY_CYCLE
CREATE TABLE IF NOT EXISTS pdq_raw.og_county_cycle (
  run_id               bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  county_no            char(3) NOT NULL,
  district_no          char(2) NOT NULL,
  cycle_year           char(4) NOT NULL,
  cycle_month          char(2) NOT NULL,
  cycle_year_month     varchar(6) NOT NULL,

  cnty_oil_prod_vol    numeric(11,0),
  cnty_oil_allow       numeric(11,0),
  cnty_oil_ending_bal  numeric(11,0),
  cnty_gas_prod_vol    numeric(11,0),
  cnty_gas_allow       numeric(11,0),
  cnty_gas_lift_inj_vol numeric(11,0),
  cnty_cond_prod_vol   numeric(11,0),
  cnty_cond_limit      numeric(11,0),
  cnty_cond_ending_bal numeric(11,0),
  cnty_csgd_prod_vol   numeric(11,0),
  cnty_csgd_limit      numeric(11,0),
  cnty_csgd_gas_lift   numeric(11,0),
  cnty_oil_tot_disp    numeric(11,0),
  cnty_gas_tot_disp    numeric(11,0),
  cnty_cond_tot_disp   numeric(11,0),
  cnty_csgd_tot_disp   numeric(11,0),
  county_name          varchar(50),
  district_name        varchar(50),
  oil_gas_code         char(1),

  row_hash             text NOT NULL,
  loaded_at            timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, county_no, cycle_year_month, coalesce(oil_gas_code,'?'))
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_county_cycle_yyyymm ON pdq_raw.og_county_cycle (cycle_year_month);
CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_county_cycle_county ON pdq_raw.og_county_cycle (county_no);

-- 2.5 OG_COUNTY_LEASE_CYCLE
CREATE TABLE IF NOT EXISTS pdq_raw.og_county_lease_cycle (
  run_id                  bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oil_gas_code            char(1) NOT NULL,
  district_no             char(2) NOT NULL,
  lease_no                varchar(6) NOT NULL,
  cycle_year              char(4) NOT NULL,
  cycle_month             char(2) NOT NULL,
  county_no               char(3) NOT NULL,

  operator_no             varchar(6),
  field_no                varchar(8),
  cycle_year_month        varchar(6),
  field_type              char(2),
  gas_well_no             varchar(6),
  prod_report_filed_flag  char(1),

  cnty_lse_oil_prod_vol   numeric(9,0),
  cnty_lse_oil_allow      numeric(9,0),
  cnty_lse_oil_ending_bal numeric(9,0),
  cnty_lse_gas_prod_vol   numeric(9,0),
  cnty_lse_gas_allow      numeric(9,0),
  cnty_lse_gas_lift_inj_vol numeric(9,0),
  cnty_lse_cond_prod_vol  numeric(9,0),
  cnty_lse_cond_limit     numeric(9,0),
  cnty_lse_cond_ending_bal numeric(9,0),
  cnty_lse_csgd_prod_vol  numeric(9,0),
  cnty_lse_csgd_limit     numeric(9,0),
  cnty_lse_csgd_gas_lift  numeric(9,0),
  cnty_lse_oil_tot_disp   numeric(9,0),
  cnty_lse_gas_tot_disp   numeric(9,0),
  cnty_lse_cond_tot_disp  numeric(9,0),
  cnty_lse_csgd_tot_disp  numeric(9,0),

  district_name           char(2),
  lease_name              varchar(50),
  operator_name           varchar(50),
  field_name              varchar(32),
  county_name             varchar(50),

  row_hash                text NOT NULL,
  loaded_at               timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, oil_gas_code, district_no, lease_no, county_no, coalesce(cycle_year_month, cycle_year||cycle_month))
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_county_lease_cycle_lease ON pdq_raw.og_county_lease_cycle (oil_gas_code, district_no, lease_no);
CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_county_lease_cycle_yyyymm ON pdq_raw.og_county_lease_cycle (cycle_year_month);
CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_county_lease_cycle_county ON pdq_raw.og_county_lease_cycle (county_no);

-- 2.6 OG_DISTRICT_CYCLE
CREATE TABLE IF NOT EXISTS pdq_raw.og_district_cycle (
  run_id             bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  district_no        char(2) NOT NULL,
  cycle_year         char(4) NOT NULL,
  cycle_month        char(2) NOT NULL,
  cycle_year_month   varchar(6),
  district_name      char(2),
  dist_oil_prod_vol  numeric(9,0),
  dist_gas_prod_vol  numeric(9,0),
  dist_cond_prod_vol numeric(9,0),
  dist_csgd_prod_vol numeric(9,0),

  row_hash           text NOT NULL,
  loaded_at          timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, district_no, coalesce(cycle_year_month, cycle_year||cycle_month))
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_district_cycle_yyyymm ON pdq_raw.og_district_cycle (cycle_year_month);

-- 2.7 OG_FIELD_CYCLE
CREATE TABLE IF NOT EXISTS pdq_raw.og_field_cycle (
  run_id              bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  district_no         char(2) NOT NULL,
  field_no            varchar(8) NOT NULL,
  cycle_year          char(4) NOT NULL,
  cycle_month         char(2) NOT NULL,
  cycle_year_month    varchar(6),
  district_name       char(2),
  field_name          varchar(32),
  field_oil_prod_vol  numeric(9,0),
  field_gas_prod_vol  numeric(9,0),
  field_cond_prod_vol numeric(9,0),
  field_csgd_prod_vol numeric(9,0),

  row_hash            text NOT NULL,
  loaded_at           timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, field_no, district_no, coalesce(cycle_year_month, cycle_year||cycle_month))
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_field_cycle_yyyymm ON pdq_raw.og_field_cycle (cycle_year_month);
CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_field_cycle_field ON pdq_raw.og_field_cycle (field_no);

-- 2.8 OG_FIELD_DW
CREATE TABLE IF NOT EXISTS pdq_raw.og_field_dw (
  run_id                 bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  field_no               varchar(8) NOT NULL,
  field_name             varchar(32) NOT NULL,
  district_no            char(2) NOT NULL,
  district_name          char(2),
  field_class            char(1),
  field_h2s_flag         char(1),
  field_manual_rev_flag  char(1),
  wildcat_flag           char(1),
  o_derived_rule_type_code char(2),
  g_derived_rule_type_code char(2),
  o_rescind_dt           date,
  g_rescind_dt           varchar(20),
  o_salt_dome_flag       char(1),
  g_salt_dome_flag       char(1),
  o_offshore_code        char(2),
  g_offshore_code        char(2),
  o_dont_permit          char(1),
  g_dont_permit          char(1),
  o_noa_man_rev_rule     varchar(2000),
  g_noa_man_rev_rule     varchar(2000),
  o_county_no            char(3),
  g_county_no            char(3),
  o_discovery_dt         date,
  g_discovery_dt         date,
  o_sched_remarks        varchar(66),
  g_sched_remarks        varchar(66),
  o_comments             varchar(66),
  g_comments             varchar(66),
  create_by              varchar(30),
  create_dt              date,
  modify_by              varchar(30),
  modify_dt              date,

  row_hash               text NOT NULL,
  loaded_at              timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, field_no)
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_field_dw_district ON pdq_raw.og_field_dw (district_no);

-- 2.9 OG_LEASE_CYCLE
CREATE TABLE IF NOT EXISTS pdq_raw.og_lease_cycle (
  run_id                  bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oil_gas_code            char(1) NOT NULL,
  district_no             char(2) NOT NULL,
  lease_no                varchar(6) NOT NULL,
  cycle_year              char(4) NOT NULL,
  cycle_month             char(2) NOT NULL,
  cycle_year_month        varchar(6) NOT NULL,
  lease_no_district_no    numeric(10,0) NOT NULL,
  operator_no             varchar(6),
  field_no                varchar(8),
  field_type              char(2),
  gas_well_no             varchar(6),
  prod_report_filed_flag  char(1),

  lease_oil_prod_vol      numeric(9,0),
  lease_oil_allow         numeric(9,0),
  lease_oil_ending_bal    numeric(9,0),
  lease_gas_prod_vol      numeric(9,0),
  lease_gas_allow         numeric(9,0),
  lease_gas_lift_inj_vol  numeric(9,0),
  lease_cond_prod_vol     numeric(9,0),
  lease_cond_limit        numeric(9,0),
  lease_cond_ending_bal   numeric(9,0),
  lease_csgd_prod_vol     numeric(9,0),
  lease_csgd_limit        numeric(9,0),
  lease_csgd_gas_lift     numeric(9,0),
  lease_oil_tot_disp      numeric(9,0),
  lease_gas_tot_disp      numeric(9,0),
  lease_cond_tot_disp     numeric(9,0),
  lease_csgd_tot_disp     numeric(9,0),

  district_name           char(2),
  lease_name              varchar(50),
  operator_name           varchar(50),
  field_name              varchar(32),

  row_hash                text NOT NULL,
  loaded_at               timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, oil_gas_code, district_no, lease_no, cycle_year_month)
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_lease_cycle_yyyymm ON pdq_raw.og_lease_cycle (cycle_year_month);
CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_lease_cycle_operator ON pdq_raw.og_lease_cycle (operator_no);
CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_lease_cycle_field ON pdq_raw.og_lease_cycle (field_no);

-- 2.10 OG_LEASE_CYCLE_DISP (called OG_LEASE_DISP_CYCLE in column defs)
CREATE TABLE IF NOT EXISTS pdq_raw.og_lease_cycle_disp (
  run_id                 bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oil_gas_code           char(1) NOT NULL,
  district_no            char(2) NOT NULL,
  lease_no               varchar(6) NOT NULL,
  cycle_year             char(4) NOT NULL,
  cycle_month            char(2) NOT NULL,
  operator_no            varchar(6),
  field_no               varchar(8),
  cycle_year_month       varchar(6),

  -- Oil disposition volumes
  lease_oil_dispcd00_vol numeric(9,0),
  lease_oil_dispcd01_vol numeric(9,0),
  lease_oil_dispcd02_vol numeric(9,0),
  lease_oil_dispcd03_vol numeric(9,0),
  lease_oil_dispcd04_vol numeric(9,0),
  lease_oil_dispcd05_vol numeric(9,0),
  lease_oil_dispcd06_vol numeric(9,0),
  lease_oil_dispcd07_vol numeric(9,0),
  lease_oil_dispcd08_vol numeric(9,0),
  lease_oil_dispcd09_vol numeric(9,0),
  lease_oil_dispcd99_vol numeric(9,0),

  -- Gas disposition volumes
  lease_gas_dispcd01_vol numeric(9,0),
  lease_gas_dispcd02_vol numeric(9,0),
  lease_gas_dispcd03_vol numeric(9,0),
  lease_gas_dispcd04_vol numeric(9,0),
  lease_gas_dispcd05_vol numeric(9,0),
  lease_gas_dispcd06_vol numeric(9,0),
  lease_gas_dispcd07_vol numeric(9,0),
  lease_gas_dispcd08_vol numeric(9,0),
  lease_gas_dispcd09_vol numeric(9,0),
  lease_gas_dispcd99_vol numeric(9,0),

  -- Condensate disposition volumes
  lease_cond_dispcd00_vol numeric(9,0),
  lease_cond_dispcd01_vol numeric(9,0),
  lease_cond_dispcd02_vol numeric(9,0),
  lease_cond_dispcd03_vol numeric(9,0),
  lease_cond_dispcd04_vol numeric(9,0),
  lease_cond_dispcd05_vol numeric(9,0),
  lease_cond_dispcd06_vol numeric(9,0),
  lease_cond_dispcd07_vol numeric(9,0),
  lease_cond_dispcd08_vol numeric(9,0),
  lease_cond_dispcd99_vol numeric(9,0),

  -- Casinghead gas disposition volumes (note the 'E' in names as supplied)
  lease_csgd_dispcde01_vol numeric(9,0),
  lease_csgd_dispcde02_vol numeric(9,0),
  lease_csgd_dispcde03_vol numeric(9,0),
  lease_csgd_dispcde04_vol numeric(9,0),
  lease_csgd_dispcde05_vol numeric(9,0),
  lease_csgd_dispcde06_vol numeric(9,0),
  lease_csgd_dispcde07_vol numeric(9,0),
  lease_csgd_dispcde08_vol numeric(9,0),
  lease_csgd_dispcde99_vol numeric(9,0),

  district_name          char(2),
  lease_name             varchar(50),
  operator_name          varchar(50),
  field_name             varchar(32),

  row_hash               text NOT NULL,
  loaded_at              timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, oil_gas_code, district_no, lease_no, coalesce(cycle_year_month, cycle_year||cycle_month))
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_lease_cycle_disp_yyyymm ON pdq_raw.og_lease_cycle_disp (cycle_year_month);

-- 2.11 OG_OPERATOR_CYCLE
CREATE TABLE IF NOT EXISTS pdq_raw.og_operator_cycle (
  run_id             bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  operator_no        varchar(6) NOT NULL,
  cycle_year         char(4) NOT NULL,
  cycle_month        char(2) NOT NULL,
  cycle_year_month   varchar(6),
  operator_name      varchar(50),
  oper_oil_prod_vol  numeric(9,0),
  oper_gas_prod_vol  numeric(9,0),
  oper_cond_prod_vol numeric(9,0),
  oper_csgd_prod_vol numeric(9,0),

  row_hash           text NOT NULL,
  loaded_at          timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, operator_no, coalesce(cycle_year_month, cycle_year||cycle_month))
);

CREATE INDEX IF NOT EXISTS ix_pdq_raw_og_operator_cycle_yyyymm ON pdq_raw.og_operator_cycle (cycle_year_month);

-- 2.12 OG_OPERATOR_DW
CREATE TABLE IF NOT EXISTS pdq_raw.og_operator_dw (
  run_id                 bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  operator_no            varchar(6) NOT NULL,
  operator_name          varchar(50),
  p5_status_code         char(4),
  p5_last_filed_dt       varchar(8),
  operator_tax_cert_flag char(1),
  operator_sb639_flag    char(1),
  fa_option_code         char(2),
  record_status_code     char(1),
  efile_status_code      char(4),
  efile_effective_dt     date,
  create_by              varchar(30),
  create_dt              date,
  modify_by              varchar(30),
  modify_dt              date,

  row_hash               text NOT NULL,
  loaded_at              timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, operator_no)
);

-- 2.13 OG_REGULATORY_LEASE_DW
CREATE TABLE IF NOT EXISTS pdq_raw.og_regulatory_lease_dw (
  run_id                bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oil_gas_code          char(1) NOT NULL,
  district_no           char(2) NOT NULL,
  lease_no              varchar(6) NOT NULL,
  district_name         char(2),
  lease_name            varchar(50),
  operator_no           varchar(6) NOT NULL,
  operator_name         varchar(50),
  field_no              varchar(8) NOT NULL,
  field_name            varchar(32),
  well_no               varchar(6),
  lease_off_sched_flag  char(1) NOT NULL,
  lease_severance_flag  char(1) NOT NULL,

  row_hash              text NOT NULL,
  loaded_at             timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, oil_gas_code, district_no, lease_no)
);

-- 2.14 OG_SUMMARY_MASTER_LARGE
CREATE TABLE IF NOT EXISTS pdq_raw.og_summary_master_large (
  run_id              bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oil_gas_code        char(1) NOT NULL,
  district_no         char(2) NOT NULL,
  lease_no            varchar(6) NOT NULL,
  operator_no         varchar(6) NOT NULL,
  field_no            varchar(8) NOT NULL,
  cycle_year_month_min numeric(9,0) NOT NULL,
  cycle_year_month_max numeric(9,0) NOT NULL,
  district_name       char(2),
  lease_name          varchar(50),
  operator_name       varchar(50),
  field_name          varchar(32),

  row_hash            text NOT NULL,
  loaded_at           timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, oil_gas_code, district_no, lease_no, operator_no, field_no)
);

-- 2.15 OG_SUMMARY_ONSHORE_LEASE
CREATE TABLE IF NOT EXISTS pdq_raw.og_summary_onshore_lease (
  run_id              bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oil_gas_code        char(1) NOT NULL,
  district_no         char(2) NOT NULL,
  lease_no            varchar(6) NOT NULL,
  operator_no         varchar(6) NOT NULL,
  field_no            varchar(8) NOT NULL,
  cycle_year_month_min numeric(9,0) NOT NULL,
  cycle_year_month_max numeric(9,0) NOT NULL,
  lease_name          varchar(50),
  operator_name       varchar(50),
  field_name          varchar(32),

  row_hash            text NOT NULL,
  loaded_at           timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, oil_gas_code, district_no, lease_no, operator_no, field_no)
);

-- 2.16 OG_WELL_COMPLETION
CREATE TABLE IF NOT EXISTS pdq_raw.og_well_completion (
  run_id                   bigint NOT NULL REFERENCES run.ingestion_run(run_id) ON DELETE CASCADE,
  oil_gas_code             char(1) NOT NULL,
  district_no              char(2) NOT NULL,
  lease_no                 varchar(6) NOT NULL,
  well_no                  varchar(6) NOT NULL,
  api_county_code          char(3) NOT NULL,
  api_unique_no            varchar(5) NOT NULL,
  onshore_assc_cnty        char(3),
  district_name            char(2),
  county_name              varchar(50),
  oil_well_unit_no          varchar(6),
  well_root_no             varchar(8),
  wellbore_shutin_dt       varchar(6),
  well_shutin_dt           varchar(6),
  well_14b2_status_code    char(1),
  well_subject_14b2_flag   char(1),
  wellbore_location_code   char(1),

  row_hash                 text NOT NULL,
  loaded_at                timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (run_id, oil_gas_code, district_no, lease_no, well_no, api_county_code, api_unique_no)
);

-- ==============================
-- 3) CORE model (conformed + "current-state" tracking)
-- ==============================

-- 3.1 Conformed dimensions (current snapshot w/ soft-delete)
-- Each dim has:
--   - natural key(s)
--   - row_hash
--   - first_seen_run_id / last_seen_run_id
--   - is_deleted (true if missing in the latest processed run)
-- Your weekly/monthly refresh can upsert by natural key; set is_deleted=true when absent.

CREATE TABLE IF NOT EXISTS core.dim_county (
  county_no              char(3) PRIMARY KEY,
  county_fips_code       char(3),
  county_name            varchar(50),
  district_no            char(2) NOT NULL,
  district_name          char(2),
  on_shore_flag          char(1),
  onshore_assc_cnty_flag char(1),

  row_hash               text NOT NULL,
  first_seen_run_id      bigint NOT NULL,
  last_seen_run_id       bigint NOT NULL,
  is_deleted             boolean NOT NULL DEFAULT false,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.dim_district (
  district_no     char(2) PRIMARY KEY,
  district_name   char(2),
  office_phone_no varchar(10),
  office_location varchar(50),

  row_hash         text NOT NULL,
  first_seen_run_id bigint NOT NULL,
  last_seen_run_id  bigint NOT NULL,
  is_deleted        boolean NOT NULL DEFAULT false,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.dim_field (
  field_no                varchar(8) PRIMARY KEY,
  field_name              varchar(32) NOT NULL,
  district_no             char(2) NOT NULL,
  district_name           char(2),
  field_class             char(1),
  field_h2s_flag          char(1),
  field_manual_rev_flag   char(1),
  wildcat_flag            char(1),
  o_derived_rule_type_code char(2),
  g_derived_rule_type_code char(2),
  o_rescind_dt            date,
  g_rescind_dt            varchar(20),
  o_salt_dome_flag        char(1),
  g_salt_dome_flag        char(1),
  o_offshore_code         char(2),
  g_offshore_code         char(2),
  o_dont_permit           char(1),
  g_dont_permit           char(1),
  o_noa_man_rev_rule      varchar(2000),
  g_noa_man_rev_rule      varchar(2000),
  o_county_no             char(3),
  g_county_no             char(3),
  o_discovery_dt          date,
  g_discovery_dt          date,

  row_hash                text NOT NULL,
  first_seen_run_id       bigint NOT NULL,
  last_seen_run_id        bigint NOT NULL,
  is_deleted              boolean NOT NULL DEFAULT false,
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_dim_field_district ON core.dim_field (district_no);

CREATE TABLE IF NOT EXISTS core.dim_operator (
  operator_no            varchar(6) PRIMARY KEY,
  operator_name          varchar(50),
  p5_status_code         char(4),
  p5_last_filed_dt       varchar(8),
  operator_tax_cert_flag char(1),
  operator_sb639_flag    char(1),
  fa_option_code         char(2),
  record_status_code     char(1),
  efile_status_code      char(4),
  efile_effective_dt     date,

  row_hash               text NOT NULL,
  first_seen_run_id      bigint NOT NULL,
  last_seen_run_id       bigint NOT NULL,
  is_deleted             boolean NOT NULL DEFAULT false,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

-- Lease is identified by (oil_gas_code, district_no, lease_no) in the dump.
CREATE TABLE IF NOT EXISTS core.dim_lease (
  oil_gas_code          char(1) NOT NULL,
  district_no           char(2) NOT NULL,
  lease_no              varchar(6) NOT NULL,

  lease_name            varchar(50),
  district_name         char(2),
  operator_no           varchar(6),
  operator_name         varchar(50),
  field_no              varchar(8),
  field_name            varchar(32),
  well_no               varchar(6),
  lease_off_sched_flag  char(1),
  lease_severance_flag  char(1),

  row_hash              text NOT NULL,
  first_seen_run_id     bigint NOT NULL,
  last_seen_run_id      bigint NOT NULL,
  is_deleted            boolean NOT NULL DEFAULT false,
  updated_at            timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (oil_gas_code, district_no, lease_no)
);

CREATE INDEX IF NOT EXISTS ix_dim_lease_operator ON core.dim_lease (operator_no);
CREATE INDEX IF NOT EXISTS ix_dim_lease_field ON core.dim_lease (field_no);

-- Well completion identifying information (as provided)
CREATE TABLE IF NOT EXISTS core.dim_well_completion (
  oil_gas_code           char(1) NOT NULL,
  district_no            char(2) NOT NULL,
  lease_no               varchar(6) NOT NULL,
  well_no                varchar(6) NOT NULL,
  api_county_code        char(3) NOT NULL,
  api_unique_no          varchar(5) NOT NULL,

  onshore_assc_cnty      char(3),
  district_name          char(2),
  county_name            varchar(50),
  oil_well_unit_no       varchar(6),
  well_root_no           varchar(8),
  wellbore_shutin_dt     varchar(6),
  well_shutin_dt         varchar(6),
  well_14b2_status_code  char(1),
  well_subject_14b2_flag char(1),
  wellbore_location_code char(1),

  row_hash               text NOT NULL,
  first_seen_run_id      bigint NOT NULL,
  last_seen_run_id       bigint NOT NULL,
  is_deleted             boolean NOT NULL DEFAULT false,
  updated_at             timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (oil_gas_code, district_no, lease_no, well_no, api_county_code, api_unique_no)
);

-- 3.2 Facts (monthly grain)
-- Prefer keeping cycle_year_month as char(6) for exact matching with source.
-- You can derive a date (first day of month) in views for time intelligence.

CREATE TABLE IF NOT EXISTS core.fact_lease_month (
  oil_gas_code            char(1) NOT NULL,
  district_no             char(2) NOT NULL,
  lease_no                varchar(6) NOT NULL,
  cycle_year_month        char(6) NOT NULL,

  lease_oil_prod_vol      numeric(9,0),
  lease_oil_allow         numeric(9,0),
  lease_oil_ending_bal    numeric(9,0),
  lease_gas_prod_vol      numeric(9,0),
  lease_gas_allow         numeric(9,0),
  lease_gas_lift_inj_vol  numeric(9,0),
  lease_cond_prod_vol     numeric(9,0),
  lease_cond_limit        numeric(9,0),
  lease_cond_ending_bal   numeric(9,0),
  lease_csgd_prod_vol     numeric(9,0),
  lease_csgd_limit        numeric(9,0),
  lease_csgd_gas_lift     numeric(9,0),
  lease_oil_tot_disp      numeric(9,0),
  lease_gas_tot_disp      numeric(9,0),
  lease_cond_tot_disp     numeric(9,0),
  lease_csgd_tot_disp     numeric(9,0),

  operator_no             varchar(6),
  field_no                varchar(8),
  field_type              char(2),
  gas_well_no             varchar(6),
  prod_report_filed_flag  char(1),

  row_hash                text NOT NULL,
  first_seen_run_id       bigint NOT NULL,
  last_seen_run_id        bigint NOT NULL,
  is_deleted              boolean NOT NULL DEFAULT false,
  updated_at              timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (oil_gas_code, district_no, lease_no, cycle_year_month)
);

CREATE INDEX IF NOT EXISTS ix_fact_lease_month_operator ON core.fact_lease_month (operator_no, cycle_year_month);
CREATE INDEX IF NOT EXISTS ix_fact_lease_month_field ON core.fact_lease_month (field_no, cycle_year_month);

-- Disposition is wide in the dump; keep the pdq_raw wide table for lineage,
-- and ALSO provide a normalized fact for analytics (code/value).
CREATE TABLE IF NOT EXISTS core.fact_lease_month_disposition (
  oil_gas_code       char(1) NOT NULL,
  district_no        char(2) NOT NULL,
  lease_no           varchar(6) NOT NULL,
  cycle_year_month   char(6) NOT NULL,

  product_type       char(4) NOT NULL, -- 'OIL','GAS','COND','CSGD'
  disp_code          char(2) NOT NULL, -- '00'..'99' (CSGD uses 01..08,99 in dump)
  volume             numeric(9,0),

  row_hash           text NOT NULL,
  first_seen_run_id  bigint NOT NULL,
  last_seen_run_id   bigint NOT NULL,
  is_deleted         boolean NOT NULL DEFAULT false,
  updated_at         timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (oil_gas_code, district_no, lease_no, cycle_year_month, product_type, disp_code)
);

CREATE INDEX IF NOT EXISTS ix_fact_disp_month ON core.fact_lease_month_disposition (cycle_year_month);
CREATE INDEX IF NOT EXISTS ix_fact_disp_lease ON core.fact_lease_month_disposition (oil_gas_code, district_no, lease_no);

-- County monthly aggregate
CREATE TABLE IF NOT EXISTS core.fact_county_month (
  county_no        char(3) NOT NULL,
  cycle_year_month char(6) NOT NULL,
  oil_gas_code     char(1) NOT NULL,

  cnty_oil_prod_vol     numeric(11,0),
  cnty_oil_allow        numeric(11,0),
  cnty_oil_ending_bal   numeric(11,0),
  cnty_gas_prod_vol     numeric(11,0),
  cnty_gas_allow        numeric(11,0),
  cnty_gas_lift_inj_vol numeric(11,0),
  cnty_cond_prod_vol    numeric(11,0),
  cnty_cond_limit       numeric(11,0),
  cnty_cond_ending_bal  numeric(11,0),
  cnty_csgd_prod_vol    numeric(11,0),
  cnty_csgd_limit       numeric(11,0),
  cnty_csgd_gas_lift    numeric(11,0),
  cnty_oil_tot_disp     numeric(11,0),
  cnty_gas_tot_disp     numeric(11,0),
  cnty_cond_tot_disp    numeric(11,0),
  cnty_csgd_tot_disp    numeric(11,0),

  row_hash         text NOT NULL,
  first_seen_run_id bigint NOT NULL,
  last_seen_run_id  bigint NOT NULL,
  is_deleted        boolean NOT NULL DEFAULT false,
  updated_at        timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (county_no, cycle_year_month, oil_gas_code)
);

-- County + Lease monthly aggregate
CREATE TABLE IF NOT EXISTS core.fact_county_lease_month (
  oil_gas_code     char(1) NOT NULL,
  district_no      char(2) NOT NULL,
  lease_no         varchar(6) NOT NULL,
  county_no        char(3) NOT NULL,
  cycle_year_month char(6) NOT NULL,

  operator_no      varchar(6),
  field_no         varchar(8),
  field_type       char(2),
  gas_well_no      varchar(6),
  prod_report_filed_flag char(1),

  cnty_lse_oil_prod_vol    numeric(9,0),
  cnty_lse_oil_allow       numeric(9,0),
  cnty_lse_oil_ending_bal  numeric(9,0),
  cnty_lse_gas_prod_vol    numeric(9,0),
  cnty_lse_gas_allow       numeric(9,0),
  cnty_lse_gas_lift_inj_vol numeric(9,0),
  cnty_lse_cond_prod_vol   numeric(9,0),
  cnty_lse_cond_limit      numeric(9,0),
  cnty_lse_cond_ending_bal numeric(9,0),
  cnty_lse_csgd_prod_vol   numeric(9,0),
  cnty_lse_csgd_limit      numeric(9,0),
  cnty_lse_csgd_gas_lift   numeric(9,0),
  cnty_lse_oil_tot_disp    numeric(9,0),
  cnty_lse_gas_tot_disp    numeric(9,0),
  cnty_lse_cond_tot_disp   numeric(9,0),
  cnty_lse_csgd_tot_disp   numeric(9,0),

  row_hash          text NOT NULL,
  first_seen_run_id bigint NOT NULL,
  last_seen_run_id  bigint NOT NULL,
  is_deleted        boolean NOT NULL DEFAULT false,
  updated_at        timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (oil_gas_code, district_no, lease_no, county_no, cycle_year_month)
);

-- District, field, operator rollups (optional but convenient)
CREATE TABLE IF NOT EXISTS core.fact_district_month (
  district_no      char(2) NOT NULL,
  cycle_year_month char(6) NOT NULL,
  dist_oil_prod_vol  numeric(9,0),
  dist_gas_prod_vol  numeric(9,0),
  dist_cond_prod_vol numeric(9,0),
  dist_csgd_prod_vol numeric(9,0),
  row_hash           text NOT NULL,
  first_seen_run_id  bigint NOT NULL,
  last_seen_run_id   bigint NOT NULL,
  is_deleted         boolean NOT NULL DEFAULT false,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (district_no, cycle_year_month)
);

CREATE TABLE IF NOT EXISTS core.fact_field_month (
  field_no         varchar(8) NOT NULL,
  district_no      char(2) NOT NULL,
  cycle_year_month char(6) NOT NULL,
  field_oil_prod_vol  numeric(9,0),
  field_gas_prod_vol  numeric(9,0),
  field_cond_prod_vol numeric(9,0),
  field_csgd_prod_vol numeric(9,0),
  row_hash           text NOT NULL,
  first_seen_run_id  bigint NOT NULL,
  last_seen_run_id   bigint NOT NULL,
  is_deleted         boolean NOT NULL DEFAULT false,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (field_no, district_no, cycle_year_month)
);

CREATE TABLE IF NOT EXISTS core.fact_operator_month (
  operator_no      varchar(6) NOT NULL,
  cycle_year_month char(6) NOT NULL,
  oper_oil_prod_vol  numeric(9,0),
  oper_gas_prod_vol  numeric(9,0),
  oper_cond_prod_vol numeric(9,0),
  oper_csgd_prod_vol numeric(9,0),
  row_hash           text NOT NULL,
  first_seen_run_id  bigint NOT NULL,
  last_seen_run_id   bigint NOT NULL,
  is_deleted         boolean NOT NULL DEFAULT false,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operator_no, cycle_year_month)
);

-- ==============================
-- 4) Views to make time handling easy (optional)
-- ==============================
CREATE OR REPLACE VIEW core.v_fact_lease_month AS
SELECT
  *,
  to_date(cycle_year_month || '01', 'YYYYMMDD') AS cycle_month_date
FROM core.fact_lease_month;

