import { z } from 'zod';

export const TexasRrcPdqConfigSchema = z.object({
  sourceUrl: z.string().url().default('https://mft.rrc.texas.gov/link/1f5ddb8d-329a-4459-b7f8-177b4f5ee60d#'),
  downloadLinkText: z.string().default('PDQ_DSV.zip'),
  batchSize: z.number().int().positive().default(1000),
});

export type TexasRrcPdqConfig = z.infer<typeof TexasRrcPdqConfigSchema>;

/**
 * Tables that should be filtered by cycle_year to reduce data volume.
 * These are the largest tables with historical production data.
 */
export const CYCLE_YEAR_FILTERED_TABLES = new Set([
  'OG_COUNTY_CYCLE_DATA_TABLE.dsv',
  'OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv',
  'OG_DISTRICT_CYCLE_DATA_TABLE.dsv',
  'OG_FIELD_CYCLE_DATA_TABLE.dsv',
  'OG_LEASE_CYCLE_DATA_TABLE.dsv',
  'OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv',
  'OG_OPERATOR_CYCLE_DATA_TABLE.dsv',
]);

// Mapping of DSV filenames to table names
export const DSV_TABLE_MAPPING: Record<string, string> = {
  'GP_COUNTY_DATA_TABLE.dsv': 'pdq_raw.gp_county',
  'GP_DATE_RANGE_CYCLE_DATA_TABLE.dsv': 'pdq_raw.gp_date_range_cycle',
  'GP_DISTRICT_DATA_TABLE.dsv': 'pdq_raw.gp_district',
  'OG_COUNTY_CYCLE_DATA_TABLE.dsv': 'pdq_raw.og_county_cycle',
  'OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv': 'pdq_raw.og_county_lease_cycle',
  'OG_DISTRICT_CYCLE_DATA_TABLE.dsv': 'pdq_raw.og_district_cycle',
  'OG_FIELD_CYCLE_DATA_TABLE.dsv': 'pdq_raw.og_field_cycle',
  'OG_FIELD_DW_DATA_TABLE.dsv': 'pdq_raw.og_field_dw',
  'OG_LEASE_CYCLE_DATA_TABLE.dsv': 'pdq_raw.og_lease_cycle',
  'OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv': 'pdq_raw.og_lease_cycle_disp',
  'OG_OPERATOR_CYCLE_DATA_TABLE.dsv': 'pdq_raw.og_operator_cycle',
  'OG_OPERATOR_DW_DATA_TABLE.dsv': 'pdq_raw.og_operator_dw',
  'OG_REGULATORY_LEASE_DW_DATA_TABLE.dsv': 'pdq_raw.og_regulatory_lease_dw',
  'OG_SUMMARY_MASTER_LARGE_DATA_TABLE.dsv': 'pdq_raw.og_summary_master_large',
  'OG_SUMMARY_ONSHORE_LEASE_DATA_TABLE.dsv': 'pdq_raw.og_summary_onshore_lease',
  'OG_WELL_COMPLETION_DATA_TABLE.dsv': 'pdq_raw.og_well_completion',
};

/**
 * Date columns by DSV file that need format transformation.
 * Format is Oracle DD-MON-YY (e.g., "16-DEC-25", "03-FEB-72")
 * DuckDB strptime format: '%d-%b-%y'
 */
export const DATE_COLUMNS_BY_FILE: Record<string, string[]> = {
  'GP_DATE_RANGE_CYCLE_DATA_TABLE.dsv': [
    'GAS_EXTRACT_DATE',
    'OIL_EXTRACT_DATE',
  ],
  'OG_FIELD_DW_DATA_TABLE.dsv': [
    'O_RESCIND_DT',
    'O_DISCOVERY_DT',
    'G_DISCOVERY_DT',
    'CREATE_DT',
    'MODIFY_DT',
  ],
  'OG_OPERATOR_DW_DATA_TABLE.dsv': [
    'EFILE_EFFECTIVE_DT',
    'CREATE_DT',
    'MODIFY_DT',
  ],
};

// DuckDB strptime format for Oracle DD-MON-YY dates
export const ORACLE_DATE_FORMAT = '%d-%b-%y';
