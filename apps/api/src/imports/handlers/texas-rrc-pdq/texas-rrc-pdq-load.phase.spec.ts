import { Test, TestingModule } from '@nestjs/testing';
import { TexasRrcPdqLoadPhase } from './texas-rrc-pdq-load.phase';
import { PrismaService } from '../../../prisma/prisma.service';
import { SystemSettingsService } from '../../../settings/system-settings/system-settings.service';
import { DuckDbService } from '../../services/duckdb.service';
import { CYCLE_YEAR_FILTERED_TABLES } from './texas-rrc-pdq.config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as path from 'path';

jest.mock('path');
jest.mock('duckdb', () => ({
  Database: jest.fn(),
}));

describe('TexasRrcPdqLoadPhase', () => {
  let phase: TexasRrcPdqLoadPhase;
  let prisma: jest.Mocked<PrismaService>;
  let systemSettingsService: jest.Mocked<SystemSettingsService>;
  let duckDbService: jest.Mocked<DuckDbService>;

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

    const mockDuckDbService = {
      loadDsvToPostgres: jest.fn(),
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
        {
          provide: DuckDbService,
          useValue: mockDuckDbService,
        },
      ],
    }).compile();

    phase = module.get<TexasRrcPdqLoadPhase>(TexasRrcPdqLoadPhase);
    prisma = module.get(PrismaService) as jest.Mocked<PrismaService>;
    systemSettingsService = module.get(SystemSettingsService) as jest.Mocked<SystemSettingsService>;
    duckDbService = module.get(DuckDbService) as jest.Mocked<DuckDbService>;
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

  describe('DuckDB integration', () => {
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

      // Mock DuckDB service to return row count
      duckDbService.loadDsvToPostgres.mockResolvedValue(BigInt(100));
    });

    describe('filtered tables', () => {
      it('should pass shouldFilterByCycleYear=true for cycle tables', async () => {
        const testFilePath = '/test/OG_LEASE_CYCLE_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('OG_LEASE_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Verify DuckDB service was called with shouldFilterByCycleYear=true
        expect(duckDbService.loadDsvToPostgres).toHaveBeenCalledWith(
          expect.objectContaining({
            filePath: testFilePath,
            tableName: 'pdq_raw.og_lease_cycle',
            runId: BigInt(1),
            minCycleYear: 2023,
            shouldFilterByCycleYear: true,
          })
        );
      });

      it('should pass shouldFilterByCycleYear=true for all 7 cycle tables', async () => {
        const cycleFiles = [
          { path: '/test/OG_COUNTY_CYCLE_DATA_TABLE.dsv', name: 'OG_COUNTY_CYCLE_DATA_TABLE.dsv', table: 'pdq_raw.og_county_cycle' },
          { path: '/test/OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv', name: 'OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv', table: 'pdq_raw.og_county_lease_cycle' },
          { path: '/test/OG_DISTRICT_CYCLE_DATA_TABLE.dsv', name: 'OG_DISTRICT_CYCLE_DATA_TABLE.dsv', table: 'pdq_raw.og_district_cycle' },
          { path: '/test/OG_FIELD_CYCLE_DATA_TABLE.dsv', name: 'OG_FIELD_CYCLE_DATA_TABLE.dsv', table: 'pdq_raw.og_field_cycle' },
          { path: '/test/OG_LEASE_CYCLE_DATA_TABLE.dsv', name: 'OG_LEASE_CYCLE_DATA_TABLE.dsv', table: 'pdq_raw.og_lease_cycle' },
          { path: '/test/OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv', name: 'OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv', table: 'pdq_raw.og_lease_cycle_disp' },
          { path: '/test/OG_OPERATOR_CYCLE_DATA_TABLE.dsv', name: 'OG_OPERATOR_CYCLE_DATA_TABLE.dsv', table: 'pdq_raw.og_operator_cycle' },
        ];

        for (const file of cycleFiles) {
          jest.clearAllMocks();
          (path.basename as jest.Mock).mockReturnValue(file.name);

          await phase.execute(mockContext, {
            success: true,
            message: 'Extracted',
            data: { extractedFiles: [file.path] },
          });

          expect(duckDbService.loadDsvToPostgres).toHaveBeenCalledWith(
            expect.objectContaining({
              filePath: file.path,
              tableName: file.table,
              shouldFilterByCycleYear: true,
              minCycleYear: 2023,
            })
          );
        }
      });

      it('should pass minCycleYear from system settings', async () => {
        systemSettingsService.getSettings.mockResolvedValue({
          imports: {
            extractionStartYear: 2024,
          },
        } as any);

        const testFilePath = '/test/OG_DISTRICT_CYCLE_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('OG_DISTRICT_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        expect(duckDbService.loadDsvToPostgres).toHaveBeenCalledWith(
          expect.objectContaining({
            minCycleYear: 2024,
            shouldFilterByCycleYear: true,
          })
        );
      });

      it('should use default minCycleYear (2023) when system settings are missing', async () => {
        systemSettingsService.getSettings.mockResolvedValue({} as any);

        const testFilePath = '/test/OG_FIELD_CYCLE_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('OG_FIELD_CYCLE_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        expect(duckDbService.loadDsvToPostgres).toHaveBeenCalledWith(
          expect.objectContaining({
            minCycleYear: 2023,
            shouldFilterByCycleYear: true,
          })
        );
      });
    });

    describe('non-filtered tables', () => {
      it('should pass shouldFilterByCycleYear=false for GP_COUNTY table', async () => {
        const testFilePath = '/test/GP_COUNTY_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('GP_COUNTY_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        expect(duckDbService.loadDsvToPostgres).toHaveBeenCalledWith(
          expect.objectContaining({
            filePath: testFilePath,
            tableName: 'pdq_raw.gp_county',
            shouldFilterByCycleYear: false,
            minCycleYear: 2023,
          })
        );
      });

      it('should pass shouldFilterByCycleYear=false for OG_FIELD_DW table', async () => {
        const testFilePath = '/test/OG_FIELD_DW_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('OG_FIELD_DW_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        expect(duckDbService.loadDsvToPostgres).toHaveBeenCalledWith(
          expect.objectContaining({
            filePath: testFilePath,
            tableName: 'pdq_raw.og_field_dw',
            shouldFilterByCycleYear: false,
          })
        );
      });

      it('should pass shouldFilterByCycleYear=false for OG_OPERATOR_DW table', async () => {
        const testFilePath = '/test/OG_OPERATOR_DW_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('OG_OPERATOR_DW_DATA_TABLE.dsv');

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        expect(duckDbService.loadDsvToPostgres).toHaveBeenCalledWith(
          expect.objectContaining({
            tableName: 'pdq_raw.og_operator_dw',
            shouldFilterByCycleYear: false,
          })
        );
      });
    });

    describe('progress tracking', () => {
      it('should emit file progress during load', async () => {
        const testFilePath = '/test/OG_LEASE_CYCLE_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('OG_LEASE_CYCLE_DATA_TABLE.dsv');

        const progressSpy = jest.fn();
        mockEmitter.on('import.file.progress', progressSpy);

        // Mock the progress callback invocation
        duckDbService.loadDsvToPostgres.mockImplementation(async (options) => {
          if (options.onProgress) {
            options.onProgress(250, 250); // Simulate progress callback
          }
          return BigInt(250);
        });

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        expect(progressSpy).toHaveBeenCalledWith({
          jobId: 'test-job-id',
          file: 'OG_LEASE_CYCLE_DATA_TABLE.dsv',
          loaded: 250,
          total: 250, // DuckDB doesn't know total upfront, so it mirrors loaded
        });
      });

      it('should update job with processed rows count', async () => {
        const testFilePath = '/test/GP_COUNTY_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('GP_COUNTY_DATA_TABLE.dsv');

        duckDbService.loadDsvToPostgres.mockResolvedValue(BigInt(500));

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: [testFilePath] },
        });

        // Check the second update call (after processing the file)
        expect(prisma.importJob.update).toHaveBeenCalledWith({
          where: { id: 'test-job-id' },
          data: {
            processedFiles: 1,
            processedRows: BigInt(500),
          },
        });
      });

      it('should accumulate rows from multiple files', async () => {
        const files = [
          '/test/GP_COUNTY_DATA_TABLE.dsv',
          '/test/OG_FIELD_DW_DATA_TABLE.dsv',
        ];

        (path.basename as jest.Mock)
          .mockReturnValueOnce('GP_COUNTY_DATA_TABLE.dsv')
          .mockReturnValueOnce('OG_FIELD_DW_DATA_TABLE.dsv');

        duckDbService.loadDsvToPostgres
          .mockResolvedValueOnce(BigInt(100))
          .mockResolvedValueOnce(BigInt(200));

        await phase.execute(mockContext, {
          success: true,
          message: 'Extracted',
          data: { extractedFiles: files },
        });

        // Check final update
        expect(prisma.importJob.update).toHaveBeenCalledWith({
          where: { id: 'test-job-id' },
          data: {
            processedFiles: 2,
            processedRows: BigInt(300),
          },
        });
      });
    });

    describe('error handling', () => {
      it('should propagate errors from DuckDB service', async () => {
        const testFilePath = '/test/OG_LEASE_CYCLE_DATA_TABLE.dsv';
        (path.basename as jest.Mock).mockReturnValue('OG_LEASE_CYCLE_DATA_TABLE.dsv');

        duckDbService.loadDsvToPostgres.mockRejectedValue(
          new Error('DuckDB connection failed')
        );

        await expect(
          phase.execute(mockContext, {
            success: true,
            message: 'Extracted',
            data: { extractedFiles: [testFilePath] },
          })
        ).rejects.toThrow('DuckDB connection failed');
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
