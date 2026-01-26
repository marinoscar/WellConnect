import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { PrismaService } from '../../prisma/prisma.service';
import { ImportHandlerRegistry } from '../handlers/import-handler.registry';
import { ImportPhaseContext, ImportPhaseResult } from '../handlers/import-phase.interface';
import { ImportJob, ImportJobStatus } from '@prisma/client';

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
   */
  async processJob(jobId: string): Promise<void> {
    const job = await this.prisma.importJob.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new Error(`Job ${jobId} not found`);
    }

    const handler = this.handlerRegistry.getOrThrow(job.handlerType);
    const workDir = path.join(this.baseWorkDir, jobId);
    fs.mkdirSync(workDir, { recursive: true });

    this.logger.log(`Starting job ${jobId} with handler ${job.handlerType}`);

    // Update job status to first phase
    await this.updateJobStatus(jobId, handler.phases[0].name as ImportJobStatus);

    const context: ImportPhaseContext = {
      job,
      emitter: this.emitter,
      workDir,
      config: job.config as Record<string, unknown>,
    };

    let previousResult: ImportPhaseResult | undefined;
    let currentPhaseIndex = 0;

    try {
      for (const phase of handler.phases) {
        // Check if job was cancelled
        const currentJob = await this.prisma.importJob.findUnique({ where: { id: jobId } });
        if (currentJob?.status === 'cancelled') {
          this.logger.log(`Job ${jobId} was cancelled`);
          return;
        }

        currentPhaseIndex++;
        await this.updateJobPhase(jobId, phase.name);

        this.logger.log(`Executing phase: ${phase.name} for job ${jobId}`);
        this.emitter.emit('import.phase.start', { jobId, phase: phase.name });

        previousResult = await phase.execute(context, previousResult);

        if (!previousResult.success) {
          throw new Error(`Phase ${phase.name} failed: ${previousResult.message}`);
        }

        this.emitter.emit('import.phase.complete', {
          jobId,
          phase: phase.name,
          result: previousResult
        });
      }

      // Mark job as completed
      await this.prisma.importJob.update({
        where: { id: jobId },
        data: {
          status: 'completed',
          completedAt: new Date(),
        },
      });

      this.emitter.emit('import.complete', { jobId, status: 'completed' });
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
            failedPhase: handler.phases[currentPhaseIndex - 1]?.name,
          },
        },
      });

      this.emitter.emit('import.complete', {
        jobId,
        status: 'failed',
        error: err.message
      });

      // Attempt rollback
      await this.rollbackPhases(context, handler.phases, currentPhaseIndex - 1);
    }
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
