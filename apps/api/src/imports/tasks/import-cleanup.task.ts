import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

@Injectable()
export class ImportCleanupTask {
  private readonly logger = new Logger(ImportCleanupTask.name);
  private readonly cleanupHours: number;
  private readonly baseWorkDir: string;

  constructor(private readonly prisma: PrismaService) {
    this.cleanupHours = parseInt(process.env.IMPORT_CLEANUP_HOURS || '24', 10);
    this.baseWorkDir = process.env.IMPORT_TEMP_DIR || path.join(os.tmpdir(), 'rrc-imports');
  }

  /**
   * Run every hour to clean up stale jobs and orphaned work directories
   */
  @Cron(CronExpression.EVERY_HOUR)
  async cleanup(): Promise<void> {
    this.logger.log('Starting import cleanup task');

    try {
      await this.cleanupStaleJobs();
      await this.cleanupOrphanedDirectories();
      this.logger.log('Import cleanup task completed');
    } catch (error: any) {
      this.logger.error(`Cleanup task failed: ${error?.message || error}`, error?.stack);
    }
  }

  /**
   * Mark jobs that have been running too long as failed
   */
  private async cleanupStaleJobs(): Promise<void> {
    const cutoffDate = new Date();
    cutoffDate.setHours(cutoffDate.getHours() - this.cleanupHours);

    const staleJobs = await this.prisma.importJob.findMany({
      where: {
        status: {
          in: ['pending', 'downloading', 'extracting', 'loading'],
        },
        startedAt: {
          lt: cutoffDate,
        },
      },
    });

    for (const job of staleJobs) {
      this.logger.warn(`Marking stale job ${job.id} as failed (started ${job.startedAt})`);

      await this.prisma.importJob.update({
        where: { id: job.id },
        data: {
          status: 'failed',
          completedAt: new Date(),
          metadata: {
            ...(job.metadata as object || {}),
            error: `Job timed out after ${this.cleanupHours} hours`,
            failedPhase: job.currentPhase,
            timedOut: true,
          },
        },
      });

      // Clean up work directory
      await this.cleanupJobDirectory(job.id);
    }

    if (staleJobs.length > 0) {
      this.logger.log(`Cleaned up ${staleJobs.length} stale jobs`);
    }
  }

  /**
   * Remove orphaned work directories (job completed/failed but directory still exists)
   */
  private async cleanupOrphanedDirectories(): Promise<void> {
    if (!fs.existsSync(this.baseWorkDir)) {
      return;
    }

    const directories = fs.readdirSync(this.baseWorkDir, { withFileTypes: true })
      .filter(dirent => dirent.isDirectory())
      .map(dirent => dirent.name);

    for (const dirName of directories) {
      // Check if there's a matching job that's still running
      const job = await this.prisma.importJob.findUnique({
        where: { id: dirName },
      });

      // If job doesn't exist or is completed/failed/cancelled, clean up directory
      if (!job || ['completed', 'failed', 'cancelled'].includes(job.status)) {
        await this.cleanupJobDirectory(dirName);
      }
    }
  }

  /**
   * Remove a job's work directory
   */
  private async cleanupJobDirectory(jobId: string): Promise<void> {
    const workDir = path.join(this.baseWorkDir, jobId);

    if (fs.existsSync(workDir)) {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
        this.logger.log(`Cleaned up work directory for job ${jobId}`);
      } catch (error: any) {
        this.logger.error(`Failed to clean up directory ${workDir}: ${error?.message || error}`);
      }
    }
  }
}
