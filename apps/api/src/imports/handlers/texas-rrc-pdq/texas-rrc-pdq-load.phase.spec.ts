import { Test, TestingModule } from '@nestjs/testing';
import { TexasRrcPdqLoadPhase } from './texas-rrc-pdq-load.phase';
import { PrismaService } from '../../../prisma/prisma.service';
import { SystemSettingsService } from '../../../settings/system-settings/system-settings.service';
import { CYCLE_YEAR_FILTERED_TABLES } from './texas-rrc-pdq.config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as fs from 'fs';
import * as path from 'path';

jest.mock('fs');
jest.mock('path');

describe('TexasRrcPdqLoadPhase', () => {
  let phase: TexasRrcPdqLoadPhase;
  let prisma: jest.Mocked<PrismaService>;
  let systemSettingsService: jest.Mocked<SystemSettingsService>;

  beforeEach(async () => {
    const mockPrisma = {
      $queryRaw: jest.fn(),
      $executeRawUnsafe: jest.fn(),
      importJob: {
        update: jest.fn(),
      },
    };

    const mockSystemSettings = {
      getSettings: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TexasRrcPdqLoadPhase,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
        {
          provide: SystemSettingsService,
          useValue: mockSystemSettings,
        },
      ],
    }).compile();

    phase = module.get<TexasRrcPdqLoadPhase>(TexasRrcPdqLoadPhase);
    prisma = module.get(PrismaService) as jest.Mocked<PrismaService>;
    systemSettingsService = module.get(SystemSettingsService) as jest.Mocked<SystemSettingsService>;
  });

  describe('CYCLE_YEAR_FILTERED_TABLES', () => {
    it('should contain exactly 7 cycle tables', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.size).toBe(7);
    });

    it('should contain OG_COUNTY_CYCLE_DATA_TABLE', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_COUNTY_CYCLE_DATA_TABLE.dsv')).toBe(true);
    });

    it('should contain OG_COUNTY_LEASE_CYCLE_DATA_TABLE', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv')).toBe(true);
    });

    it('should contain OG_DISTRICT_CYCLE_DATA_TABLE', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_DISTRICT_CYCLE_DATA_TABLE.dsv')).toBe(true);
    });

    it('should contain OG_FIELD_CYCLE_DATA_TABLE', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_FIELD_CYCLE_DATA_TABLE.dsv')).toBe(true);
    });

    it('should contain OG_LEASE_CYCLE_DATA_TABLE', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_LEASE_CYCLE_DATA_TABLE.dsv')).toBe(true);
    });

    it('should contain OG_LEASE_CYCLE_DISP_DATA_TABLE', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv')).toBe(true);
    });

    it('should contain OG_OPERATOR_CYCLE_DATA_TABLE', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_OPERATOR_CYCLE_DATA_TABLE.dsv')).toBe(true);
    });

    it('should not contain non-cycle tables', () => {
      expect(CYCLE_YEAR_FILTERED_TABLES.has('GP_COUNTY_DATA_TABLE.dsv')).toBe(false);
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_FIELD_DW_DATA_TABLE.dsv')).toBe(false);
      expect(CYCLE_YEAR_FILTERED_TABLES.has('OG_OPERATOR_DW_DATA_TABLE.dsv')).toBe(false);
    });

    it('should have all entries ending with .dsv', () => {
      const allEntries = Array.from(CYCLE_YEAR_FILTERED_TABLES);

      allEntries.forEach((entry) => {
        expect(entry).toMatch(/\.dsv$/);
      });
    });

    it('should have all entries starting with OG_', () => {
      const allEntries = Array.from(CYCLE_YEAR_FILTERED_TABLES);

      allEntries.forEach((entry) => {
        expect(entry).toMatch(/^OG_/);
      });
    });

    it('should have all entries containing CYCLE in the name', () => {
      const allEntries = Array.from(CYCLE_YEAR_FILTERED_TABLES);

      allEntries.forEach((entry) => {
        expect(entry).toMatch(/CYCLE/);
      });
    });
  });

  describe('cycle year filtering logic', () => {
    let mockEmitter: EventEmitter2;
    let mockContext: any;

    beforeEach(() => {
      mockEmitter = new EventEmitter2();
      mockContext = {
        job: {
          id: 'test-job-id',
          handlerName: 'texas-rrc-pdq',
          status: 'running',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        config: {
          sourceUrl: 'https://example.com',
          downloadLinkText: 'Download',
          batchSize: 1000,
        },
        emitter: mockEmitter,
      };

      // Mock system settings to return extraction start year
      systemSettingsService.getSettings.mockResolvedValue({
        imports: {
          extractionStartYear: 2023,
        },
      } as any);

      // Mock ingestion run creation
      (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ run_id: BigInt(1) }]);
      (prisma.importJob.update as jest.Mock).mockResolvedValue({} as any);
      (prisma.$executeRawUnsafe as jest.Mock).mockResolvedValue(0);
    });

    describe('filtered tables', () => {
      it('should skip rows with cycle_year before minCycleYear', async () => {
        const testFilePath = '/test/OG_LEASE_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}OPERATOR_NO}DISTRICT_NO
2020}123456}01
2023}789012}02
2024}345678}03`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_LEASE_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should only insert 2 rows (2023 and 2024), not the 2020 row
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        // Count the number of value placeholders (rows)
        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(2); // Only 2 rows should be inserted
      });

      it('should include rows with cycle_year equal to minCycleYear', async () => {
        const testFilePath = '/test/OG_COUNTY_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}COUNTY_NO}DISTRICT_NO
2023}001}01
2024}002}02`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_COUNTY_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should insert both rows (2023 and 2024)
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(2);
      });

      it('should include rows with cycle_year greater than minCycleYear', async () => {
        const testFilePath = '/test/OG_DISTRICT_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}DISTRICT_NO}FIELD_NO
2024}01}0001
2025}02}0002
2026}03}0003`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_DISTRICT_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should insert all 3 rows (all >= 2023)
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(3);
      });

      it('should handle missing CYCLE_YEAR column gracefully', async () => {
        const testFilePath = '/test/OG_FIELD_CYCLE_DATA_TABLE.dsv';
        const csvContent = `FIELD_NO}DISTRICT_NO
0001}01
0002}02`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_FIELD_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // When CYCLE_YEAR column is missing, row['CYCLE_YEAR'] returns undefined,
        // which gets coerced to '0' by the || operator, then parseInt('0') = 0,
        // which is < 2023, so rows are filtered out
        // Since all rows are filtered, no insert should happen
        expect(prisma.$executeRawUnsafe).not.toHaveBeenCalled();
      });

      it('should handle empty CYCLE_YEAR values', async () => {
        const testFilePath = '/test/OG_OPERATOR_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}OPERATOR_NO}DISTRICT_NO
}123456}01
2024}789012}02`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_OPERATOR_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Empty cycle_year gets coerced to '0' by || operator,
        // parseInt('0') = 0 which is < 2023, so first row is filtered out
        // Only the 2024 row should be inserted
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(1);
      });

      it('should handle null CYCLE_YEAR values', async () => {
        const testFilePath = '/test/OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}LEASE_NO}DISTRICT_NO
null}12345}01
2025}67890}02`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should include both rows (null converts to NaN, which fails < check)
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(2);
      });
    });

    describe('non-filtered tables', () => {
      it('should include all rows for GP_COUNTY table regardless of cycle_year', async () => {
        const testFilePath = '/test/GP_COUNTY_DATA_TABLE.dsv';
        const csvContent = `COUNTY_NO}COUNTY_NAME
001}Anderson
002}Andrews
003}Angelina`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('GP_COUNTY_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should insert all 3 rows (no filtering for non-cycle tables)
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(3);
      });

      it('should include all rows for OG_FIELD_DW table regardless of year values', async () => {
        const testFilePath = '/test/OG_FIELD_DW_DATA_TABLE.dsv';
        const csvContent = `FIELD_NO}FIELD_NAME}DISCOVERY_DATE
0001}ABERNATHY NE}1950-01-01
0002}ABILENE NW}2025-06-15`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_FIELD_DW_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should insert both rows (no cycle_year filtering)
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(2);
      });

      it('should include all rows for OG_OPERATOR_DW table', async () => {
        const testFilePath = '/test/OG_OPERATOR_DW_DATA_TABLE.dsv';
        const csvContent = `OPERATOR_NO}OPERATOR_NAME
123456}ABC ENERGY INC
789012}XYZ OIL CORP`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_OPERATOR_DW_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should insert both rows
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(2);
      });
    });

    describe('edge cases', () => {
      it('should handle very old cycle_year values', async () => {
        const testFilePath = '/test/OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}COUNTY_NO}LEASE_NO
1900}001}12345
2023}002}67890`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should only insert the 2023 row
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(1);
      });

      it('should handle future cycle_year values', async () => {
        const testFilePath = '/test/OG_LEASE_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}LEASE_NO}DISTRICT_NO
2030}12345}01
2050}67890}02`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_LEASE_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should insert both future rows (>= 2023)
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(2);
      });

      it('should respect custom minCycleYear from system settings', async () => {
        // Override system settings to use 2024 as min year
        systemSettingsService.getSettings.mockResolvedValue({
          imports: {
            extractionStartYear: 2024,
          },
        } as any);

        const testFilePath = '/test/OG_DISTRICT_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}DISTRICT_NO}FIELD_NO
2023}01}0001
2024}02}0002
2025}03}0003`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_DISTRICT_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should only insert 2024 and 2025 rows (not 2023)
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(2);
      });

      it('should use default minCycleYear when system settings are missing', async () => {
        // Mock system settings to return undefined imports config
        systemSettingsService.getSettings.mockResolvedValue({} as any);

        const testFilePath = '/test/OG_FIELD_CYCLE_DATA_TABLE.dsv';
        const csvContent = `CYCLE_YEAR}FIELD_NO}DISTRICT_NO
2022}0001}01
2023}0002}02`;

        (fs.readFileSync as jest.Mock).mockReturnValue(csvContent);
        (path.basename as jest.Mock).mockReturnValue('OG_FIELD_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Should use default 2023, so only second row is inserted
        expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
        const insertCall = (prisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
        const insertSql = insertCall[0] as string;

        const valueGroups = insertSql.match(/\((\$\d+,?\s*)+\)/g);
        expect(valueGroups).toHaveLength(1);
      });
    });
  });

  describe('phase metadata', () => {
    it('should have correct phase name', () => {
      expect(phase.name).toBe('load');
    });

    it('should have descriptive phase description', () => {
      expect(phase.description).toBe('Load DSV files into PostgreSQL');
    });
  });
});
