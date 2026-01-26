import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import { ImportPhase, ImportPhaseContext, ImportPhaseResult } from '../handlers/import-phase.interface';

@Injectable()
export class CleanupPhase implements ImportPhase {
  readonly name = 'cleanup';
  readonly description = 'Clean up temporary files';

  private readonly logger = new Logger(CleanupPhase.name);

  async execute(context: ImportPhaseContext): Promise<ImportPhaseResult> {
    const { job, emitter, workDir } = context;

    try {
      this.logger.log(`Cleaning up work directory for job ${job.id}: ${workDir}`);
      this.emitProgress(emitter, job.id, 'cleanup', 0, 'Starting cleanup...');

      if (fs.existsSync(workDir)) {
        fs.rmSync(workDir, { recursive: true, force: true });
        this.logger.log(`Removed work directory: ${workDir}`);
      }

      this.emitProgress(emitter, job.id, 'cleanup', 100, 'Cleanup complete');

      return {
        success: true,
        message: 'Cleanup complete',
      };
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Cleanup failed: ${err.message}`, err.stack);
      // Cleanup failures are non-fatal, just log and continue
      return {
        success: true,
        message: `Cleanup partial: ${err.message}`,
      };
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
