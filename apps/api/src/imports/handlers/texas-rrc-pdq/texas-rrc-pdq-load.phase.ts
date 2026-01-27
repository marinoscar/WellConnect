import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { SystemSettingsService } from '../../../settings/system-settings/system-settings.service';
import * as path from 'path';
import { ImportPhase, ImportPhaseContext, ImportPhaseResult } from '../import-phase.interface';
import { DSV_TABLE_MAPPING, TexasRrcPdqConfig, CYCLE_YEAR_FILTERED_TABLES, DATE_COLUMNS_BY_FILE, ORACLE_DATE_FORMAT } from './texas-rrc-pdq.config';
import { DuckDbService } from '../../services/duckdb.service';

@Injectable()
export class TexasRrcPdqLoadPhase implements ImportPhase {
  readonly name = 'load';
  readonly description = 'Load DSV files into PostgreSQL';

  private readonly logger = new Logger(TexasRrcPdqLoadPhase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly duckDbService: DuckDbService,
  ) {}

  async execute(context: ImportPhaseContext, previousResult?: ImportPhaseResult): Promise<ImportPhaseResult> {
    const { job, emitter } = context;
    const config = context.config as TexasRrcPdqConfig;
    const extractedFiles = previousResult?.data?.extractedFiles as string[] || [];

    try {
      this.emitProgress(emitter, job.id, 'load', 0, 'Creating ingestion run...');

      // Get import settings from system settings
      const systemSettings = await this.systemSettingsService.getSettings();
      const importSettings = {
        minCycleYear: systemSettings?.imports?.extractionStartYear || 2023,
        chunkSizeBytes: systemSettings?.imports?.chunkSizeBytes || 524_288_000,
        maxRetries: systemSettings?.imports?.maxRetries || 3,
        retryWaitSeconds: systemSettings?.imports?.retryWaitSeconds || 5,
      };

      // Estimate rows per chunk: chunkSizeBytes / ~500 bytes per row
      const chunkSizeRows = Math.max(10000, Math.floor(importSettings.chunkSizeBytes / 500));

      this.logger.log(`Using import settings: minCycleYear=${importSettings.minCycleYear}, chunkSizeRows=${chunkSizeRows}, maxRetries=${importSettings.maxRetries}, retryWaitSeconds=${importSettings.retryWaitSeconds}`);

      // Create ingestion run record
      const runId = await this.createIngestionRun();
      this.logger.log(`Created ingestion run: ${runId}`);

      // Filter DSV files only
      const dsvFiles = extractedFiles.filter(f => f.endsWith('.dsv'));
      const totalFiles = dsvFiles.length;
      let filesProcessed = 0;
      let totalRows = BigInt(0);

      for (const filePath of dsvFiles) {
        const fileName = path.basename(filePath);
        const tableName = DSV_TABLE_MAPPING[fileName];

        if (!tableName) {
          this.logger.warn(`Unknown DSV file: ${fileName}, skipping`);
          continue;
        }

        this.emitProgress(
          emitter,
          job.id,
          'load',
          Math.floor((filesProcessed / totalFiles) * 100),
          `Loading ${fileName}...`
        );

        // Update job with current file
        await this.prisma.importJob.update({
          where: { id: job.id },
          data: { currentFile: fileName },
        });

        // Check if this file should be filtered by cycle_year
        const shouldFilterByCycleYear = CYCLE_YEAR_FILTERED_TABLES.has(fileName);

        // Get date columns for this file (if any)
        const dateColumns = DATE_COLUMNS_BY_FILE[fileName] || [];

        const rowsLoaded = await this.loadDsvFile(
          filePath,
          tableName,
          runId,
          importSettings.minCycleYear,
          shouldFilterByCycleYear,
          chunkSizeRows,
          importSettings.maxRetries,
          importSettings.retryWaitSeconds,
          dateColumns,
          (loaded, total) => {
            // Emit file-level progress
            emitter.emit('import.file.progress', {
              jobId: job.id,
              file: fileName,
              loaded,
              total,
            });
          }
        );

        totalRows += rowsLoaded;
        filesProcessed++;

        // Update job progress
        await this.prisma.importJob.update({
          where: { id: job.id },
          data: {
            processedFiles: filesProcessed,
            processedRows: totalRows,
          },
        });

        this.logger.log(`Loaded ${rowsLoaded} rows from ${fileName}`);
      }

      // Update job with run ID
      await this.prisma.importJob.update({
        where: { id: job.id },
        data: { runId },
      });

      this.emitProgress(emitter, job.id, 'load', 100, `Loaded ${totalRows} rows`);

      return {
        success: true,
        message: `Loaded ${totalRows} rows from ${filesProcessed} files`,
        data: { runId: runId.toString(), totalRows: totalRows.toString(), filesProcessed },
      };
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Load failed: ${err.message}`, err.stack);
      throw error;
    }
  }

  private async createIngestionRun(): Promise<bigint> {
    const result = await this.prisma.$queryRaw<{ run_id: bigint }[]>`
      INSERT INTO run.ingestion_run (source_schema, source_zip_name, dump_frequency)
      VALUES ('texas-rrc-pdq', 'PDQ_DSV.zip', 'Monthly')
      RETURNING run_id
    `;
    return result[0].run_id;
  }

  private async loadDsvFile(
    filePath: string,
    tableName: string,
    runId: bigint,
    minCycleYear: number,
    shouldFilterByCycleYear: boolean,
    chunkSizeRows: number,
    maxRetries: number,
    retryWaitSeconds: number,
    dateColumns: string[],
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<bigint> {
    // Use DuckDB for efficient out-of-core processing
    const rowsLoaded = await this.duckDbService.loadDsvToPostgres({
      filePath,
      tableName,
      runId,
      minCycleYear,
      shouldFilterByCycleYear,
      chunkSizeRows,
      maxRetries,
      retryWaitSeconds,
      dateColumns,
      dateFormat: ORACLE_DATE_FORMAT,
      onProgress,
    });

    return rowsLoaded;
  }


  private emitProgress(emitter: any, jobId: string, phase: string, progress: number, message: string): void {
    emitter.emit('import.progress', {
      jobId,
      phase,
      progress,
      message,
      timestamp: new Date().toISOString(),
    });
  }
}
