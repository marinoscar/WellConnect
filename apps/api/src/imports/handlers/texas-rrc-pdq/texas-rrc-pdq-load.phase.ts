import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { SystemSettingsService } from '../../../settings/system-settings/system-settings.service';
import * as fs from 'fs';
import * as path from 'path';
import { parse } from 'csv-parse';
import { createHash } from 'crypto';
import { ImportPhase, ImportPhaseContext, ImportPhaseResult } from '../import-phase.interface';
import { DSV_TABLE_MAPPING, TexasRrcPdqConfig, CYCLE_YEAR_FILTERED_TABLES } from './texas-rrc-pdq.config';

@Injectable()
export class TexasRrcPdqLoadPhase implements ImportPhase {
  readonly name = 'load';
  readonly description = 'Load DSV files into PostgreSQL';

  private readonly logger = new Logger(TexasRrcPdqLoadPhase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly systemSettingsService: SystemSettingsService,
  ) {}

  async execute(context: ImportPhaseContext, previousResult?: ImportPhaseResult): Promise<ImportPhaseResult> {
    const { job, emitter } = context;
    const config = context.config as TexasRrcPdqConfig;
    const extractedFiles = previousResult?.data?.extractedFiles as string[] || [];

    try {
      this.emitProgress(emitter, job.id, 'load', 0, 'Creating ingestion run...');

      // Get extraction start year from system settings
      const systemSettings = await this.systemSettingsService.getSettings();
      const minCycleYear = systemSettings?.imports?.extractionStartYear || 2023;
      this.logger.log(`Using extraction start year: ${minCycleYear}`);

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

        const rowsLoaded = await this.loadDsvFile(
          filePath,
          tableName,
          runId,
          config.batchSize,
          minCycleYear,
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
    batchSize: number,
    minCycleYear: number,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<bigint> {
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const lines = fileContent.split('\n').filter(line => line.trim());
    const totalLines = lines.length - 1; // Exclude header
    let loadedRows = BigInt(0);

    // Check if this file should be filtered by cycle_year
    const fileName = path.basename(filePath);
    const shouldFilterByCycleYear = CYCLE_YEAR_FILTERED_TABLES.has(fileName);
    let skippedRows = 0;

    return new Promise((resolve, reject) => {
      const parser = parse(fileContent, {
        delimiter: '}',
        columns: true,
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
      });

      const batch: Record<string, string>[] = [];

      parser.on('data', async (row: Record<string, string>) => {
        // Filter by cycle_year if this is a filtered table
        if (shouldFilterByCycleYear && minCycleYear) {
          const cycleYear = parseInt(row['CYCLE_YEAR'] || '0', 10);
          if (cycleYear < minCycleYear) {
            skippedRows++;
            return; // Skip this row
          }
        }

        batch.push(row);

        if (batch.length >= batchSize) {
          parser.pause();
          try {
            await this.insertBatch(tableName, [...batch], runId);
            loadedRows += BigInt(batch.length);
            batch.length = 0;
            if (onProgress) onProgress(Number(loadedRows), totalLines);
          } catch (error) {
            parser.destroy(error as Error);
            return;
          }
          parser.resume();
        }
      });

      parser.on('end', async () => {
        // Insert remaining rows
        if (batch.length > 0) {
          try {
            await this.insertBatch(tableName, batch, runId);
            loadedRows += BigInt(batch.length);
            if (onProgress) onProgress(Number(loadedRows), totalLines);
          } catch (error) {
            reject(error);
            return;
          }
        }

        // Log skipped rows if any
        if (skippedRows > 0) {
          this.logger.log(`Skipped ${skippedRows} rows (cycle_year < ${minCycleYear}) from ${fileName}`);
        }

        resolve(loadedRows);
      });

      parser.on('error', reject);
    });
  }

  private async insertBatch(
    tableName: string,
    rows: Record<string, string>[],
    runId: bigint,
  ): Promise<void> {
    if (rows.length === 0) return;

    // Get column names from first row (lowercase to match DB)
    const columns = Object.keys(rows[0]).map(c => c.toLowerCase());

    // Build parameterized insert statement
    const [schema, table] = tableName.split('.');
    const columnList = ['run_id', ...columns, 'row_hash'].join(', ');

    // Build values for each row
    const values: unknown[] = [];
    const valuePlaceholders: string[] = [];
    let paramIndex = 1;

    for (const row of rows) {
      const rowValues = columns.map(col => {
        const value = row[col.toUpperCase()] ?? row[col] ?? null;
        return value === '' ? null : value;
      });

      // Compute row hash from non-null business columns
      const hashInput = rowValues.filter(v => v !== null).join('|');
      const rowHash = createHash('sha256').update(hashInput).digest('hex');

      // Add run_id, all column values, and row_hash
      const rowPlaceholders = [
        `$${paramIndex++}`, // run_id
        ...rowValues.map(() => `$${paramIndex++}`),
        `$${paramIndex++}`, // row_hash
      ];

      valuePlaceholders.push(`(${rowPlaceholders.join(', ')})`);
      values.push(runId, ...rowValues, rowHash);
    }

    const insertSql = `
      INSERT INTO ${schema}.${table} (${columnList})
      VALUES ${valuePlaceholders.join(', ')}
      ON CONFLICT DO NOTHING
    `;

    await this.prisma.$executeRawUnsafe(insertSql, ...values);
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
