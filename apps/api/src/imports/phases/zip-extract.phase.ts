import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as unzipper from 'unzipper';
import { ImportPhase, ImportPhaseContext, ImportPhaseResult } from '../handlers/import-phase.interface';

@Injectable()
export class ZipExtractPhase implements ImportPhase {
  readonly name = 'extract';
  readonly description = 'Extract ZIP archive';

  private readonly logger = new Logger(ZipExtractPhase.name);

  async execute(context: ImportPhaseContext, previousResult?: ImportPhaseResult): Promise<ImportPhaseResult> {
    const { job, emitter, workDir } = context;

    const downloadPath = previousResult?.data?.downloadPath as string;
    if (!downloadPath) {
      throw new Error('No download path from previous phase');
    }

    try {
      this.logger.log(`Extracting ${downloadPath} for job ${job.id}`);
      this.emitProgress(emitter, job.id, 'extract', 0, 'Starting extraction...');

      const extractDir = path.join(workDir, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });

      const extractedFiles: string[] = [];
      let totalBytes = 0;
      let extractedBytes = 0;

      // First pass: get total size
      const zipInfo = await unzipper.Open.file(downloadPath);
      totalBytes = zipInfo.files.reduce((sum, f) => sum + f.uncompressedSize, 0);
      const totalFiles = zipInfo.files.filter(f => f.type === 'File').length;

      this.emitProgress(emitter, job.id, 'extract', 5, `Found ${totalFiles} files to extract`);

      // Extract files
      let filesProcessed = 0;
      for (const entry of zipInfo.files) {
        if (entry.type === 'File') {
          const filePath = path.join(extractDir, entry.path);
          const fileDir = path.dirname(filePath);

          fs.mkdirSync(fileDir, { recursive: true });

          await new Promise<void>((resolve, reject) => {
            entry.stream()
              .pipe(fs.createWriteStream(filePath))
              .on('finish', () => {
                extractedBytes += entry.uncompressedSize;
                resolve();
              })
              .on('error', reject);
          });

          extractedFiles.push(filePath);
          filesProcessed++;

          const progress = Math.min(95, 5 + Math.floor((filesProcessed / totalFiles) * 90));
          this.emitProgress(emitter, job.id, 'extract', progress, `Extracted ${filesProcessed}/${totalFiles} files`);
        }
      }

      this.logger.log(`Extraction complete: ${extractedFiles.length} files`);
      this.emitProgress(emitter, job.id, 'extract', 100, `Extracted ${extractedFiles.length} files`);

      return {
        success: true,
        message: `Extracted ${extractedFiles.length} files`,
        data: {
          extractDir,
          extractedFiles,
          totalFiles: extractedFiles.length,
        },
      };
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Extraction failed: ${err.message}`, err.stack);
      throw error;
    }
  }

  async rollback(context: ImportPhaseContext): Promise<void> {
    const extractDir = path.join(context.workDir, 'extracted');
    if (fs.existsSync(extractDir)) {
      fs.rmSync(extractDir, { recursive: true, force: true });
    }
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
