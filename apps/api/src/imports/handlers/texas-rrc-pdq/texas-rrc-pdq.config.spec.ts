import { TexasRrcPdqConfigSchema, DSV_TABLE_MAPPING } from './texas-rrc-pdq.config';

describe('TexasRrcPdqConfig', () => {
  describe('TexasRrcPdqConfigSchema', () => {
    describe('valid config parsing', () => {
      it('should parse valid config with all fields', () => {
        const validConfig = {
          sourceUrl: 'https://example.com/data',
          downloadLinkText: 'Download ZIP',
          batchSize: 500,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(validConfig);

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data).toEqual(validConfig);
        }
      });

      it('should apply default values when fields are missing', () => {
        const minimalConfig = {};

        const result = TexasRrcPdqConfigSchema.safeParse(minimalConfig);

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.sourceUrl).toBe(
            'https://mft.rrc.texas.gov/link/1f5ddb8d-329a-4459-b7f8-177b4f5ee60d#'
          );
          expect(result.data.downloadLinkText).toBe('PDQ_DSV.zip');
          expect(result.data.batchSize).toBe(1000);
        }
      });

      it('should apply default sourceUrl when not provided', () => {
        const config = {
          downloadLinkText: 'Custom Download',
          batchSize: 2000,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(config);

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.sourceUrl).toBe(
            'https://mft.rrc.texas.gov/link/1f5ddb8d-329a-4459-b7f8-177b4f5ee60d#'
          );
          expect(result.data.downloadLinkText).toBe('Custom Download');
          expect(result.data.batchSize).toBe(2000);
        }
      });

      it('should apply default downloadLinkText when not provided', () => {
        const config = {
          sourceUrl: 'https://custom.com/data',
          batchSize: 750,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(config);

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.sourceUrl).toBe('https://custom.com/data');
          expect(result.data.downloadLinkText).toBe('PDQ_DSV.zip');
          expect(result.data.batchSize).toBe(750);
        }
      });

      it('should apply default batchSize when not provided', () => {
        const config = {
          sourceUrl: 'https://custom.com/data',
          downloadLinkText: 'Get Data',
        };

        const result = TexasRrcPdqConfigSchema.safeParse(config);

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.sourceUrl).toBe('https://custom.com/data');
          expect(result.data.downloadLinkText).toBe('Get Data');
          expect(result.data.batchSize).toBe(1000);
        }
      });
    });

    describe('invalid config rejection', () => {
      it('should reject invalid URL format', () => {
        const invalidConfig = {
          sourceUrl: 'not-a-valid-url',
          downloadLinkText: 'Download',
          batchSize: 1000,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(invalidConfig);

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0].path).toContain('sourceUrl');
        }
      });

      it('should reject non-URL strings', () => {
        const invalidConfig = {
          sourceUrl: 'just some text',
        };

        const result = TexasRrcPdqConfigSchema.safeParse(invalidConfig);

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0].message).toContain('Invalid url');
        }
      });

      it('should reject non-integer batchSize', () => {
        const invalidConfig = {
          batchSize: 123.45,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(invalidConfig);

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0].path).toContain('batchSize');
        }
      });

      it('should reject negative batchSize', () => {
        const invalidConfig = {
          batchSize: -100,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(invalidConfig);

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0].path).toContain('batchSize');
        }
      });

      it('should reject zero batchSize', () => {
        const invalidConfig = {
          batchSize: 0,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(invalidConfig);

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0].path).toContain('batchSize');
        }
      });

      it('should reject non-string downloadLinkText', () => {
        const invalidConfig = {
          downloadLinkText: 12345,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(invalidConfig as any);

        expect(result.success).toBe(false);
      });

      it('should reject non-string sourceUrl', () => {
        const invalidConfig = {
          sourceUrl: 12345,
        };

        const result = TexasRrcPdqConfigSchema.safeParse(invalidConfig as any);

        expect(result.success).toBe(false);
      });
    });

    describe('edge cases', () => {
      it('should handle empty object with all defaults', () => {
        const result = TexasRrcPdqConfigSchema.parse({});

        expect(result.sourceUrl).toBe(
          'https://mft.rrc.texas.gov/link/1f5ddb8d-329a-4459-b7f8-177b4f5ee60d#'
        );
        expect(result.downloadLinkText).toBe('PDQ_DSV.zip');
        expect(result.batchSize).toBe(1000);
      });

      it('should accept very large batchSize', () => {
        const config = { batchSize: 1000000 };

        const result = TexasRrcPdqConfigSchema.safeParse(config);

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.data.batchSize).toBe(1000000);
        }
      });

      it('should accept https and http URLs', () => {
        const httpsConfig = { sourceUrl: 'https://example.com/data' };
        const httpConfig = { sourceUrl: 'http://example.com/data' };

        const httpsResult = TexasRrcPdqConfigSchema.safeParse(httpsConfig);
        const httpResult = TexasRrcPdqConfigSchema.safeParse(httpConfig);

        expect(httpsResult.success).toBe(true);
        expect(httpResult.success).toBe(true);
      });
    });
  });

  describe('DSV_TABLE_MAPPING', () => {
    it('should have exactly 16 table mappings', () => {
      const tableCount = Object.keys(DSV_TABLE_MAPPING).length;

      expect(tableCount).toBe(16);
    });

    it('should have correct mapping for GP tables', () => {
      expect(DSV_TABLE_MAPPING['GP_COUNTY_DATA_TABLE.dsv']).toBe(
        'pdq_raw.gp_county'
      );
      expect(DSV_TABLE_MAPPING['GP_DATE_RANGE_CYCLE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.gp_date_range_cycle'
      );
      expect(DSV_TABLE_MAPPING['GP_DISTRICT_DATA_TABLE.dsv']).toBe(
        'pdq_raw.gp_district'
      );
    });

    it('should have correct mapping for OG tables', () => {
      expect(DSV_TABLE_MAPPING['OG_COUNTY_CYCLE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_county_cycle'
      );
      expect(DSV_TABLE_MAPPING['OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_county_lease_cycle'
      );
      expect(DSV_TABLE_MAPPING['OG_DISTRICT_CYCLE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_district_cycle'
      );
      expect(DSV_TABLE_MAPPING['OG_FIELD_CYCLE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_field_cycle'
      );
      expect(DSV_TABLE_MAPPING['OG_FIELD_DW_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_field_dw'
      );
      expect(DSV_TABLE_MAPPING['OG_LEASE_CYCLE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_lease_cycle'
      );
      expect(DSV_TABLE_MAPPING['OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_lease_cycle_disp'
      );
      expect(DSV_TABLE_MAPPING['OG_OPERATOR_CYCLE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_operator_cycle'
      );
      expect(DSV_TABLE_MAPPING['OG_OPERATOR_DW_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_operator_dw'
      );
      expect(DSV_TABLE_MAPPING['OG_REGULATORY_LEASE_DW_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_regulatory_lease_dw'
      );
      expect(DSV_TABLE_MAPPING['OG_SUMMARY_MASTER_LARGE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_summary_master_large'
      );
      expect(DSV_TABLE_MAPPING['OG_SUMMARY_ONSHORE_LEASE_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_summary_onshore_lease'
      );
      expect(DSV_TABLE_MAPPING['OG_WELL_COMPLETION_DATA_TABLE.dsv']).toBe(
        'pdq_raw.og_well_completion'
      );
    });

    it('should use consistent schema prefix (pdq_raw)', () => {
      const allValues = Object.values(DSV_TABLE_MAPPING);

      allValues.forEach((tableName) => {
        expect(tableName).toMatch(/^pdq_raw\./);
      });
    });

    it('should have all keys ending with .dsv', () => {
      const allKeys = Object.keys(DSV_TABLE_MAPPING);

      allKeys.forEach((key) => {
        expect(key).toMatch(/\.dsv$/);
      });
    });

    it('should have unique table names', () => {
      const allValues = Object.values(DSV_TABLE_MAPPING);
      const uniqueValues = new Set(allValues);

      expect(uniqueValues.size).toBe(allValues.length);
    });

    it('should have unique DSV filenames', () => {
      const allKeys = Object.keys(DSV_TABLE_MAPPING);
      const uniqueKeys = new Set(allKeys);

      expect(uniqueKeys.size).toBe(allKeys.length);
    });

    it('should map all expected GP files', () => {
      const gpFiles = [
        'GP_COUNTY_DATA_TABLE.dsv',
        'GP_DATE_RANGE_CYCLE_DATA_TABLE.dsv',
        'GP_DISTRICT_DATA_TABLE.dsv',
      ];

      gpFiles.forEach((file) => {
        expect(DSV_TABLE_MAPPING[file]).toBeDefined();
        expect(DSV_TABLE_MAPPING[file]).toBeTruthy();
      });
    });

    it('should map all expected OG files', () => {
      const ogFiles = [
        'OG_COUNTY_CYCLE_DATA_TABLE.dsv',
        'OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv',
        'OG_DISTRICT_CYCLE_DATA_TABLE.dsv',
        'OG_FIELD_CYCLE_DATA_TABLE.dsv',
        'OG_FIELD_DW_DATA_TABLE.dsv',
        'OG_LEASE_CYCLE_DATA_TABLE.dsv',
        'OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv',
        'OG_OPERATOR_CYCLE_DATA_TABLE.dsv',
        'OG_OPERATOR_DW_DATA_TABLE.dsv',
        'OG_REGULATORY_LEASE_DW_DATA_TABLE.dsv',
        'OG_SUMMARY_MASTER_LARGE_DATA_TABLE.dsv',
        'OG_SUMMARY_ONSHORE_LEASE_DATA_TABLE.dsv',
        'OG_WELL_COMPLETION_DATA_TABLE.dsv',
      ];

      ogFiles.forEach((file) => {
        expect(DSV_TABLE_MAPPING[file]).toBeDefined();
        expect(DSV_TABLE_MAPPING[file]).toBeTruthy();
      });
    });
  });
});
