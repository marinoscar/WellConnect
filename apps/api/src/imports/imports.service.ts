import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../prisma/prisma.service';
import { ImportHandlerRegistry } from './handlers/import-handler.registry';
import { ImportProcessingService } from './processing';
import { CreateImportJobDto, ListImportJobsDto, ImportJobResponseDto } from './dto';
import { ImportJob, ImportJobStatus, User } from '@prisma/client';
import { IMPORT_EVENTS } from './events';

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly handlerRegistry: ImportHandlerRegistry,
    private readonly processingService: ImportProcessingService,
    private readonly emitter: EventEmitter2,
  ) {}

  /**
   * Create a new import job
   */
  async createJob(dto: CreateImportJobDto, user: User): Promise<ImportJob> {
    // Validate handler exists and is enabled
    const handler = this.handlerRegistry.get(dto.handlerType);
    if (!handler) {
      throw new BadRequestException(`Unknown handler type: ${dto.handlerType}`);
    }
    if (!handler.enabled) {
      throw new BadRequestException(`Handler '${dto.handlerType}' is not enabled`);
    }

    // Merge config with defaults and validate
    const config = { ...handler.getDefaultConfig(), ...dto.config };
    const validationResult = handler.configSchema.safeParse(config);
    if (!validationResult.success) {
      throw new BadRequestException(`Invalid configuration: ${validationResult.error.message}`);
    }

    // Check for existing running jobs (prevent concurrent imports)
    const runningJob = await this.prisma.importJob.findFirst({
      where: {
        status: { in: ['pending', 'downloading', 'extracting', 'loading'] },
      },
    });
    if (runningJob) {
      throw new BadRequestException('Another import job is already running. Please wait for it to complete.');
    }

    // Create job
    const job = await this.prisma.importJob.create({
      data: {
        handlerType: dto.handlerType,
        config: validationResult.data,
        createdById: user.id,
      },
    });

    this.logger.log(`Created import job ${job.id} with handler ${dto.handlerType}`);

    // Start processing asynchronously (fire and forget)
    setImmediate(() => {
      this.processingService.processJob(job.id).catch(error => {
        this.logger.error(`Failed to process job ${job.id}: ${error.message}`);
      });
    });

    return job;
  }

  /**
   * List import jobs with pagination and filtering
   */
  async listJobs(dto: ListImportJobsDto): Promise<{ jobs: ImportJob[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (dto.handlerType) where.handlerType = dto.handlerType;
    if (dto.status) where.status = dto.status;

    const [jobs, total] = await Promise.all([
      this.prisma.importJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: ((dto.page || 1) - 1) * (dto.limit || 10),
        take: dto.limit || 10,
        include: { createdBy: { select: { id: true, email: true, displayName: true } } },
      }),
      this.prisma.importJob.count({ where }),
    ]);

    return { jobs, total };
  }

  /**
   * Get a single job by ID
   */
  async getJob(id: string): Promise<ImportJob> {
    const job = await this.prisma.importJob.findUnique({
      where: { id },
      include: { createdBy: { select: { id: true, email: true, displayName: true } } },
    });
    if (!job) {
      throw new NotFoundException(`Import job ${id} not found`);
    }
    return job;
  }

  /**
   * Cancel a running job
   */
  async cancelJob(id: string): Promise<ImportJob> {
    const job = await this.getJob(id);

    const cancellableStatuses: ImportJobStatus[] = ['pending', 'downloading', 'extracting', 'loading'];
    if (!cancellableStatuses.includes(job.status)) {
      throw new BadRequestException(`Cannot cancel job in status: ${job.status}`);
    }

    const updatedJob = await this.prisma.importJob.update({
      where: { id },
      data: {
        status: 'cancelled',
        completedAt: new Date(),
        metadata: {
          ...(job.metadata as object || {}),
          cancelledAt: new Date().toISOString(),
          cancelledDuringPhase: job.currentPhase,
        },
      },
    });

    // Emit cancellation event
    this.emitter.emit(IMPORT_EVENTS.COMPLETE, {
      jobId: id,
      status: 'cancelled',
      message: `Job cancelled during ${job.currentPhase || 'pending'} phase`,
    });

    this.logger.log(`Job ${id} cancelled`);
    return updatedJob;
  }

  /**
   * Retry a failed job - creates new job with same config
   */
  async retryJob(id: string, user: User): Promise<ImportJob> {
    const job = await this.getJob(id);

    const retryableStatuses: ImportJobStatus[] = ['failed', 'cancelled'];
    if (!retryableStatuses.includes(job.status)) {
      throw new BadRequestException(
        `Cannot retry job in status: ${job.status}. Only failed or cancelled jobs can be retried.`
      );
    }

    // Create a new job with same configuration
    const newJob = await this.createJob(
      {
        handlerType: job.handlerType,
        config: job.config as Record<string, unknown>,
      },
      user,
    );

    // Link the retry to original job
    await this.prisma.importJob.update({
      where: { id: newJob.id },
      data: {
        metadata: {
          ...(newJob.metadata as object || {}),
          retriedFromJobId: id,
        },
      },
    });

    // Update original job metadata
    await this.prisma.importJob.update({
      where: { id },
      data: {
        metadata: {
          ...(job.metadata as object || {}),
          retriedAsJobId: newJob.id,
        },
      },
    });

    this.logger.log(`Job ${id} retried as new job ${newJob.id}`);
    return newJob;
  }

  /**
   * Convert ImportJob to response DTO (handles BigInt serialization)
   */
  toResponseDto(job: ImportJob): ImportJobResponseDto {
    return {
      ...job,
      currentPhase: job.currentPhase ?? undefined,
      currentFile: job.currentFile ?? undefined,
      downloadPath: job.downloadPath ?? undefined,
      startedAt: job.startedAt ?? undefined,
      completedAt: job.completedAt ?? undefined,
      totalRows: job.totalRows.toString(),
      processedRows: job.processedRows.toString(),
      runId: job.runId?.toString(),
      config: job.config as Record<string, unknown>,
      metadata: job.metadata as Record<string, unknown>,
    };
  }
}
