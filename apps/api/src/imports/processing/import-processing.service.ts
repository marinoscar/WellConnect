import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { PrismaService } from '../../prisma/prisma.service';
import { ImportHandlerRegistry } from '../handlers/import-handler.registry';
import {
  ImportPhaseContext,
  ImportPhaseResult,
  ImportJobCheckpoint,
  ImportCheckpointFileState,
} from '../handlers/import-phase.interface';
import { ImportJob, ImportJobStatus } from '@prisma/client';
import { IMPORT_EVENTS } from '../events';

@Injectable()
export class ImportProcessingService {
  private readonly logger = new Logger(ImportProcessingService.name);
  private readonly baseWorkDir: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly emitter: EventEmitter2,
    private readonly handlerRegistry: ImportHandlerRegistry,
  ) {
    this.baseWorkDir = process.env.IMPORT_TEMP_DIR || path.join(os.tmpdir(), 'rrc-imports');
    fs.mkdirSync(this.baseWorkDir, { recursive: true });
  }

  /**
   * Start processing an import job
   * @param jobId The job ID to process
   * @param resumeFromCheckpoint If true, attempt to resume from last checkpoint
   */
  async processJob(jobId: string, resumeFromCheckpoint = false): Promise<void> {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new Error(`Job ${jobId} not found`);
    }

    // Helper to check if job was cancelled
    const checkCancelled = async (): Promise<boolean> => {
      const currentJob = await this.prisma.importJob.findUnique({
        where: { id: jobId },
        select: { status: true },
      });
      return currentJob?.status === 'cancelled';
    };

    const handler = this.handlerRegistry.getOrThrow(job.handlerType);
    const workDir = path.join(this.baseWorkDir, jobId);
    fs.mkdirSync(workDir, { recursive: true });

    // Determine starting phase based on checkpoint
    let startPhaseIndex = 0;
    let previousResult: ImportPhaseResult | undefined;

    if (resumeFromCheckpoint) {
      const metadata = job.metadata as Record<string, unknown> | null;
      const checkpoint = metadata?.checkpoint as ImportJobCheckpoint | undefined;

      if (checkpoint && checkpoint.lastCompletedPhaseIndex >= 0) {
        // Validate checkpoint files still exist
        const validation = this.validateCheckpointFiles(checkpoint);

        if (validation.valid) {
          startPhaseIndex = checkpoint.lastCompletedPhaseIndex + 1;
          // Rebuild previousResult from checkpoint
          const lastPhaseName = checkpoint.lastCompletedPhaseName;
          const lastPhaseResult = checkpoint.phaseResults[lastPhaseName];
          if (lastPhaseResult) {
            previousResult = {
              success: true,
              data: lastPhaseResult.data,
            };
          }
          this.logger.log(
            `Resuming job ${jobId} from phase index ${startPhaseIndex} (${handler.phases[startPhaseIndex]?.name})`,
          );
        } else {
          this.logger.warn(`Checkpoint validation failed: ${validation.reason}`);
          this.logger.log(`Falling back to start from beginning for job ${jobId}`);
        }
      }
    }

    this.logger.log(`Starting job ${jobId} with handler ${job.handlerType} at phase index ${startPhaseIndex}`);

    // Update job status to current phase
    await this.updateJobStatus(jobId, this.phaseNameToStatus(handler.phases[startPhaseIndex].name));

    const context: ImportPhaseContext = {
      job,
      emitter: this.emitter,
      workDir,
      config: job.config as Record<string, unknown>,
    };

    let currentPhaseIndex = startPhaseIndex;

    try {
      for (let i = startPhaseIndex; i < handler.phases.length; i++) {
        const phase = handler.phases[i];
        // Check if job was cancelled before starting phase
        if (await checkCancelled()) {
          this.logger.log(`Job ${jobId} was cancelled before phase ${phase.name}`);
          this.emitter.emit(IMPORT_EVENTS.COMPLETE, {
            jobId,
            status: 'cancelled' as const,
            message: `Cancelled before ${phase.name} phase`,
          });
          return;
        }

        currentPhaseIndex = i;
        await this.updateJobPhase(jobId, phase.name);

        this.logger.log(`Executing phase: ${phase.name} for job ${jobId}`);
        this.emitter.emit(IMPORT_EVENTS.PHASE_START, { jobId, phase: phase.name });

        previousResult = await phase.execute(context, previousResult);

        if (!previousResult.success) {
          throw new Error(`Phase ${phase.name} failed: ${previousResult.message}`);
        }

        this.emitter.emit(IMPORT_EVENTS.PHASE_COMPLETE, {
          jobId,
          phase: phase.name,
          result: previousResult
        });

        // Save checkpoint after successful phase completion
        await this.saveCheckpoint(jobId, i, phase.name, previousResult);

        // Check if job was cancelled during phase
        if (await checkCancelled()) {
          this.logger.log(`Job ${jobId} was cancelled during phase ${phase.name}`);
          if (phase.rollback) {
            await phase.rollback(context);
          }
          this.emitter.emit(IMPORT_EVENTS.COMPLETE, {
            jobId,
            status: 'cancelled' as const,
            message: `Cancelled during ${phase.name} phase`,
          });
          return;
        }
      }

      // Mark job as completed
      await this.prisma.importJob.update({
        where: { id: jobId },
        data: {
          status: 'completed',
          completedAt: new Date(),
        },
      });

      this.emitter.emit(IMPORT_EVENTS.COMPLETE, { jobId, status: 'completed' });
      this.logger.log(`Job ${jobId} completed successfully`);

    } catch (error) {
      const err = error as Error;
      this.logger.error(`Job ${jobId} failed: ${err.message}`, err.stack);

      // Mark job as failed
      await this.prisma.importJob.update({
        where: { id: jobId },
        data: {
          status: 'failed',
          completedAt: new Date(),
          metadata: {
            ...(job.metadata as object || {}),
            error: err.message,
            errorStack: err.stack,
            failedPhase: handler.phases[currentPhaseIndex]?.name,
          },
        },
      });

      this.emitter.emit(IMPORT_EVENTS.COMPLETE, {
        jobId,
        status: 'failed',
        error: err.message
      });

      // Attempt rollback
      await this.rollbackPhases(context, handler.phases, currentPhaseIndex);
    }
  }

  /**
   * Save checkpoint after a phase completes successfully
   */
  private async saveCheckpoint(
    jobId: string,
    phaseIndex: number,
    phaseName: string,
    result: ImportPhaseResult,
  ): Promise<void> {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job) {
      return;
    }

    const existingMetadata = (job.metadata as Record<string, unknown>) || {};
    const existingCheckpoint = (existingMetadata.checkpoint as ImportJobCheckpoint) || {
      lastCompletedPhaseIndex: -1,
      lastCompletedPhaseName: '',
      checkpointedAt: '',
      phaseResults: {},
    };

    // Build file state for verification on resume
    const fileState = this.buildFileState(result, phaseName, existingCheckpoint.fileState);

    const checkpoint: ImportJobCheckpoint = {
      lastCompletedPhaseIndex: phaseIndex,
      lastCompletedPhaseName: phaseName,
      checkpointedAt: new Date().toISOString(),
      phaseResults: {
        ...existingCheckpoint.phaseResults,
        [phaseName]: {
          completedAt: new Date().toISOString(),
          data: result.data || {},
        },
      },
      fileState,
    };

    const updatedMetadata = {
      ...existingMetadata,
      checkpoint,
    };

    await this.prisma.importJob.update({
      where: { id: jobId },
      data: {
        metadata: updatedMetadata as object,
      },
    });

    this.logger.log(`Saved checkpoint for job ${jobId} after phase ${phaseName} (index ${phaseIndex})`);
  }

  /**
   * Build file state for checkpoint validation
   */
  private buildFileState(
    result: ImportPhaseResult,
    phaseName: string,
    existingFileState?: ImportCheckpointFileState,
  ): ImportCheckpointFileState {
    const fileState: ImportCheckpointFileState = { ...existingFileState };

    if (phaseName === 'download' && result.data?.downloadPath) {
      const downloadPath = result.data.downloadPath as string;
      fileState.downloadPath = downloadPath;
      if (fs.existsSync(downloadPath)) {
        const stats = fs.statSync(downloadPath);
        fileState.downloadFileSize = stats.size;
      }
    }

    if (phaseName === 'extract' && result.data?.extractDir) {
      fileState.extractDir = result.data.extractDir as string;
      fileState.extractedFiles = result.data.extractedFiles as string[];
      fileState.extractedFilesCount = (result.data.extractedFiles as string[])?.length || 0;
    }

    return fileState;
  }

  /**
   * Validate that checkpoint files still exist for resume
   */
  private validateCheckpointFiles(
    checkpoint: ImportJobCheckpoint,
  ): { valid: boolean; reason?: string } {
    const fileState = checkpoint.fileState;
    if (!fileState) {
      return { valid: true }; // No files to validate
    }

    // Validate download file if we're resuming after download phase
    if (checkpoint.lastCompletedPhaseName === 'download' && fileState.downloadPath) {
      if (!fs.existsSync(fileState.downloadPath)) {
        return { valid: false, reason: `Download file not found: ${fileState.downloadPath}` };
      }
      if (fileState.downloadFileSize) {
        const stats = fs.statSync(fileState.downloadPath);
        if (stats.size !== fileState.downloadFileSize) {
          return {
            valid: false,
            reason: `Download file size mismatch: expected ${fileState.downloadFileSize}, got ${stats.size}`,
          };
        }
      }
    }

    // Validate extracted files if we're resuming after extract phase
    if (checkpoint.lastCompletedPhaseName === 'extract' && fileState.extractDir) {
      if (!fs.existsSync(fileState.extractDir)) {
        return { valid: false, reason: `Extract directory not found: ${fileState.extractDir}` };
      }
      const extractedFiles = fileState.extractedFiles || [];
      for (const file of extractedFiles) {
        if (!fs.existsSync(file)) {
          return { valid: false, reason: `Extracted file not found: ${file}` };
        }
      }
    }

    return { valid: true };
  }

  private async rollbackPhases(
    context: ImportPhaseContext,
    phases: any[],
    fromIndex: number
  ): Promise<void> {
    for (let i = fromIndex; i >= 0; i--) {
      const phase = phases[i];
      if (phase.rollback) {
        try {
          await phase.rollback(context);
          this.logger.log(`Rolled back phase: ${phase.name}`);
        } catch (error) {
          const err = error as Error;
          this.logger.error(`Rollback failed for phase ${phase.name}: ${err.message}`);
        }
      }
    }
  }

  /**
   * Map phase names to ImportJobStatus enum values
   */
  private phaseNameToStatus(phaseName: string): ImportJobStatus {
    const mapping: Record<string, ImportJobStatus> = {
      download: 'downloading',
      extract: 'extracting',
      load: 'loading',
      cleanup: 'cleanup',
    };

    const status = mapping[phaseName];
    if (!status) {
      throw new Error(`Unknown phase name: ${phaseName}`);
    }

    return status;
  }

  private async updateJobStatus(jobId: string, status: ImportJobStatus): Promise<void> {
    await this.prisma.importJob.update({
      where: { id: jobId },
      data: {
        status,
        startedAt: new Date(),
      },
    });
  }

  private async updateJobPhase(jobId: string, phase: string): Promise<void> {
    await this.prisma.importJob.update({
      where: { id: jobId },
      data: { currentPhase: phase },
    });
  }
}
