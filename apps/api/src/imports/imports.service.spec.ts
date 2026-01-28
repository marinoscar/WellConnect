import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ImportsService } from './imports.service';
import { PrismaService } from '../prisma/prisma.service';
import { ImportHandlerRegistry } from './handlers/import-handler.registry';
import { ImportProcessingService } from './processing';
import { createMockPrismaService, MockPrismaService } from '../../test/mocks/prisma.mock';
import { ImportHandler, ImportHandlerInfo } from './handlers/import-handler.interface';
import { z } from 'zod';
import { ImportJob, ImportJobStatus, User } from '@prisma/client';

describe('ImportsService', () => {
  let service: ImportsService;
  let mockPrisma: MockPrismaService;
  let mockHandlerRegistry: jest.Mocked<ImportHandlerRegistry>;
  let mockProcessingService: jest.Mocked<ImportProcessingService>;
  let mockEmitter: jest.Mocked<EventEmitter2>;

  const mockUser: User = {
    id: 'user-1',
    email: 'test@example.com',
    displayName: 'Test User',
    providerDisplayName: 'Test User',
    profileImageUrl: null,
    providerProfileImageUrl: null,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // Helper to create complete ImportJob mock
  const createMockJob = (overrides: Partial<ImportJob> = {}): ImportJob => ({
    id: 'job-1',
    handlerType: 'test-handler',
    config: {},
    status: 'pending' as ImportJobStatus,
    currentPhase: null,
    currentFile: null,
    totalFiles: 0,
    processedFiles: 0,
    metadata: {},
    totalRows: BigInt(0),
    processedRows: BigInt(0),
    runId: null,
    downloadPath: null,
    createdById: mockUser.id,
    createdAt: new Date(),
    updatedAt: new Date(),
    startedAt: null,
    completedAt: null,
    ...overrides,
  });

  const testConfigSchema = z.object({
    testField: z.string().default('default-value'),
  });

  const createMockHandler = (type: string, enabled = true): ImportHandler => ({
    type,
    name: `${type} Handler`,
    description: `Description for ${type}`,
    enabled,
    configSchema: testConfigSchema,
    phases: [],
    getDefaultConfig: () => ({ testField: 'default-value' }),
    validatePrerequisites: jest.fn().mockResolvedValue(undefined),
    getInfo: (): ImportHandlerInfo => ({
      type,
      name: `${type} Handler`,
      description: `Description for ${type}`,
      enabled,
    }),
  });

  beforeEach(async () => {
    mockPrisma = createMockPrismaService();
    mockHandlerRegistry = {
      register: jest.fn(),
      get: jest.fn(),
      getOrThrow: jest.fn(),
      has: jest.fn(),
      list: jest.fn(),
      listInfo: jest.fn(),
      listEnabled: jest.fn(),
      onModuleInit: jest.fn(),
    } as any;
    mockProcessingService = {
      processJob: jest.fn().mockResolvedValue(undefined),
    } as any;
    mockEmitter = {
      emit: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ImportsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ImportHandlerRegistry, useValue: mockHandlerRegistry },
        { provide: ImportProcessingService, useValue: mockProcessingService },
        { provide: EventEmitter2, useValue: mockEmitter },
      ],
    }).compile();

    service = module.get<ImportsService>(ImportsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('createJob', () => {
    it('should create job with valid handler type', async () => {
      const handler = createMockHandler('test-handler');
      const mockJob = createMockJob({
        id: 'job-1',
        handlerType: 'test-handler',
        config: { testField: 'default-value' },
      });

      mockHandlerRegistry.get.mockReturnValue(handler);
      mockPrisma.importJob.findFirst.mockResolvedValue(null); // No running jobs
      mockPrisma.importJob.create.mockResolvedValue(mockJob as any);

      const result = await service.createJob(
        { handlerType: 'test-handler', config: {} },
        mockUser
      );

      expect(result).toEqual(mockJob);
      expect(mockPrisma.importJob.create).toHaveBeenCalledWith({
        data: {
          handlerType: 'test-handler',
          config: { testField: 'default-value' },
          createdById: mockUser.id,
        },
      });
      expect(mockProcessingService.processJob).not.toHaveBeenCalled(); // Called asynchronously
    });

    it('should reject unknown handler types', async () => {
      mockHandlerRegistry.get.mockReturnValue(undefined);

      await expect(
        service.createJob({ handlerType: 'unknown-handler', config: {} }, mockUser)
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createJob({ handlerType: 'unknown-handler', config: {} }, mockUser)
      ).rejects.toThrow('Unknown handler type: unknown-handler');

      expect(mockPrisma.importJob.create).not.toHaveBeenCalled();
    });

    it('should reject disabled handlers', async () => {
      const disabledHandler = createMockHandler('disabled-handler', false);
      mockHandlerRegistry.get.mockReturnValue(disabledHandler);

      await expect(
        service.createJob({ handlerType: 'disabled-handler', config: {} }, mockUser)
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createJob({ handlerType: 'disabled-handler', config: {} }, mockUser)
      ).rejects.toThrow("Handler 'disabled-handler' is not enabled");

      expect(mockPrisma.importJob.create).not.toHaveBeenCalled();
    });

    it('should prevent concurrent jobs', async () => {
      const handler = createMockHandler('test-handler');
      const runningJob: ImportJob = {
        id: 'running-job',
        handlerType: 'test-handler',
        config: {},
        status: 'downloading' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: null,
      };

      mockHandlerRegistry.get.mockReturnValue(handler);
      mockPrisma.importJob.findFirst.mockResolvedValue(runningJob as any);

      await expect(
        service.createJob({ handlerType: 'test-handler', config: {} }, mockUser)
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createJob({ handlerType: 'test-handler', config: {} }, mockUser)
      ).rejects.toThrow('Another import job is already running');

      expect(mockPrisma.importJob.create).not.toHaveBeenCalled();
    });

    it('should reject invalid config', async () => {
      const handler = createMockHandler('test-handler');
      mockHandlerRegistry.get.mockReturnValue(handler);
      mockPrisma.importJob.findFirst.mockResolvedValue(null);

      // Invalid config (testField should be string, not number)
      await expect(
        service.createJob(
          { handlerType: 'test-handler', config: { testField: 123 } as any },
          mockUser
        )
      ).rejects.toThrow(BadRequestException);

      expect(mockPrisma.importJob.create).not.toHaveBeenCalled();
    });

    it('should merge config with defaults', async () => {
      const handler = createMockHandler('test-handler');
      const mockJob: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: { testField: 'custom-value' },
        status: 'pending' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: null,
        completedAt: null,
      };

      mockHandlerRegistry.get.mockReturnValue(handler);
      mockPrisma.importJob.findFirst.mockResolvedValue(null);
      mockPrisma.importJob.create.mockResolvedValue(mockJob as any);

      await service.createJob(
        { handlerType: 'test-handler', config: { testField: 'custom-value' } },
        mockUser
      );

      expect(mockPrisma.importJob.create).toHaveBeenCalledWith({
        data: {
          handlerType: 'test-handler',
          config: { testField: 'custom-value' },
          createdById: mockUser.id,
        },
      });
    });
  });

  describe('listJobs', () => {
    it('should list jobs with pagination and filters', async () => {
      const mockJobs: ImportJob[] = [
        {
          id: 'job-1',
          handlerType: 'test-handler',
          config: {},
          status: 'completed' as ImportJobStatus,
          currentPhase: null,
          metadata: {},
          totalRows: BigInt(100),
          processedRows: BigInt(100),
          runId: BigInt(1),
          createdById: mockUser.id,
          createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
          startedAt: new Date(),
          completedAt: new Date(),
        },
      ];

      mockPrisma.importJob.findMany.mockResolvedValue(mockJobs as any);
      mockPrisma.importJob.count.mockResolvedValue(1);

      const result = await service.listJobs({
        page: 1,
        limit: 10,
        handlerType: 'test-handler',
        status: 'completed' as ImportJobStatus,
      });

      expect(result.jobs).toEqual(mockJobs);
      expect(result.total).toBe(1);
      expect(mockPrisma.importJob.findMany).toHaveBeenCalledWith({
        where: {
          handlerType: 'test-handler',
          status: 'completed',
        },
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 10,
        include: { createdBy: { select: { id: true, email: true, displayName: true } } },
      });
    });

    it('should handle pagination correctly', async () => {
      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockPrisma.importJob.count.mockResolvedValue(25);

      await service.listJobs({ page: 2, limit: 10 });

      expect(mockPrisma.importJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 10,
          take: 10,
        })
      );
    });

    it('should list jobs without filters', async () => {
      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockPrisma.importJob.count.mockResolvedValue(0);

      const result = await service.listJobs({ page: 1, limit: 10 });

      expect(mockPrisma.importJob.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {},
        })
      );
      expect(result.jobs).toEqual([]);
      expect(result.total).toBe(0);
    });
  });

  describe('getJob', () => {
    it('should return job by ID', async () => {
      const mockJob: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'completed' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(100),
        processedRows: BigInt(100),
        runId: BigInt(1),
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);

      const result = await service.getJob('job-1');

      expect(result).toEqual(mockJob);
      expect(mockPrisma.importJob.findUnique).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        include: { createdBy: { select: { id: true, email: true, displayName: true } } },
      });
    });

    it('should throw NotFoundException for non-existent job', async () => {
      mockPrisma.importJob.findUnique.mockResolvedValue(null);

      await expect(service.getJob('non-existent')).rejects.toThrow(NotFoundException);
      await expect(service.getJob('non-existent')).rejects.toThrow(
        'Import job non-existent not found'
      );
    });
  });

  describe('cancelJob', () => {
    it('should cancel running job', async () => {
      const runningJob: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'downloading' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: null,
      };

      const cancelledJob: ImportJob = {
        ...runningJob,
        status: 'cancelled' as ImportJobStatus,
        completedAt: new Date(),
      };

      mockPrisma.importJob.findUnique.mockResolvedValue(runningJob as any);
      mockPrisma.importJob.update.mockResolvedValue(cancelledJob as any);

      const result = await service.cancelJob('job-1');

      expect(result.status).toBe('cancelled');
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'cancelled',
          completedAt: expect.any(Date),
          metadata: expect.objectContaining({
            cancelledAt: expect.any(String),
            cancelledDuringPhase: 'download',
          }),
        },
      });
      expect(mockEmitter.emit).toHaveBeenCalled();
    });

    it('should reject cancel for non-cancellable statuses', async () => {
      const completedJob: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'completed' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(100),
        processedRows: BigInt(100),
        runId: BigInt(1),
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      mockPrisma.importJob.findUnique.mockResolvedValue(completedJob as any);

      await expect(service.cancelJob('job-1')).rejects.toThrow(BadRequestException);
      await expect(service.cancelJob('job-1')).rejects.toThrow(
        'Cannot cancel job in status: completed'
      );

      expect(mockPrisma.importJob.update).not.toHaveBeenCalled();
    });

    it('should cancel job in pending status', async () => {
      const pendingJob: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'pending' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: null,
        completedAt: null,
      };

      const cancelledJob: ImportJob = {
        ...pendingJob,
        status: 'cancelled' as ImportJobStatus,
        completedAt: new Date(),
      };

      mockPrisma.importJob.findUnique.mockResolvedValue(pendingJob as any);
      mockPrisma.importJob.update.mockResolvedValue(cancelledJob as any);

      const result = await service.cancelJob('job-1');

      expect(result.status).toBe('cancelled');
    });
  });

  describe('retryJob', () => {
    it('should retry failed job by resuming existing job', async () => {
      const failedJob = createMockJob({
        id: 'failed-job',
        status: 'failed' as ImportJobStatus,
        currentPhase: 'loading',
        metadata: { error: 'Something went wrong' },
        completedAt: new Date(),
      });

      const updatedJob = createMockJob({
        ...failedJob,
        status: 'pending' as ImportJobStatus,
        completedAt: null,
        metadata: { retryCount: 1, lastRetryAt: expect.any(String), lastRetryBy: mockUser.id },
      });

      mockPrisma.importJob.findUnique.mockResolvedValue(failedJob as any);
      mockPrisma.importJob.findFirst.mockResolvedValue(null); // No running jobs
      mockPrisma.importJob.update.mockResolvedValue(updatedJob as any);

      const result = await service.retryJob('failed-job', mockUser);

      expect(result.id).toBe('failed-job'); // Same job ID, not a new job
      expect(result.status).toBe('pending');
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'failed-job' },
        data: {
          status: 'pending',
          completedAt: null,
          metadata: expect.objectContaining({
            retryCount: 1,
            lastRetryAt: expect.any(String),
            lastRetryBy: mockUser.id,
          }),
        },
        include: { createdBy: { select: { id: true, email: true, displayName: true } } },
      });
    });

    it('should call processJob with resume=true when checkpoint exists', async () => {
      const checkpoint = {
        lastCompletedPhaseIndex: 0,
        lastCompletedPhaseName: 'download',
        checkpointedAt: new Date().toISOString(),
        phaseResults: {
          download: { completedAt: new Date().toISOString(), data: {} },
        },
      };
      const failedJob = createMockJob({
        id: 'failed-job',
        status: 'failed' as ImportJobStatus,
        metadata: { checkpoint },
        completedAt: new Date(),
      });

      mockPrisma.importJob.findUnique.mockResolvedValue(failedJob as any);
      mockPrisma.importJob.findFirst.mockResolvedValue(null);
      mockPrisma.importJob.update.mockResolvedValue(failedJob as any);

      await service.retryJob('failed-job', mockUser);

      // Wait for setImmediate to execute
      await new Promise(resolve => setImmediate(resolve));

      expect(mockProcessingService.processJob).toHaveBeenCalledWith('failed-job', true);
    });

    it('should call processJob with resume=false when no checkpoint exists', async () => {
      const failedJob = createMockJob({
        id: 'failed-job',
        status: 'failed' as ImportJobStatus,
        metadata: {},
        completedAt: new Date(),
      });

      mockPrisma.importJob.findUnique.mockResolvedValue(failedJob as any);
      mockPrisma.importJob.findFirst.mockResolvedValue(null);
      mockPrisma.importJob.update.mockResolvedValue(failedJob as any);

      await service.retryJob('failed-job', mockUser);

      // Wait for setImmediate to execute
      await new Promise(resolve => setImmediate(resolve));

      expect(mockProcessingService.processJob).toHaveBeenCalledWith('failed-job', false);
    });

    it('should increment retry count on each retry', async () => {
      const failedJob = createMockJob({
        id: 'failed-job',
        status: 'failed' as ImportJobStatus,
        metadata: { retryCount: 2 },
        completedAt: new Date(),
      });

      mockPrisma.importJob.findUnique.mockResolvedValue(failedJob as any);
      mockPrisma.importJob.findFirst.mockResolvedValue(null);
      mockPrisma.importJob.update.mockResolvedValue(failedJob as any);

      await service.retryJob('failed-job', mockUser);

      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'failed-job' },
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            retryCount: 3,
          }),
        }),
        include: { createdBy: { select: { id: true, email: true, displayName: true } } },
      });
    });

    it('should reject retry for non-retryable statuses', async () => {
      const completedJob = createMockJob({
        id: 'job-1',
        status: 'completed' as ImportJobStatus,
      });

      mockPrisma.importJob.findUnique.mockResolvedValue(completedJob as any);

      await expect(service.retryJob('job-1', mockUser)).rejects.toThrow(
        BadRequestException
      );
      await expect(service.retryJob('job-1', mockUser)).rejects.toThrow(
        'Cannot retry job in status: completed'
      );

      expect(mockPrisma.importJob.update).not.toHaveBeenCalled();
    });

    it('should reject retry when another job is running', async () => {
      const failedJob = createMockJob({
        id: 'failed-job',
        status: 'failed' as ImportJobStatus,
      });
      const runningJob = createMockJob({
        id: 'running-job',
        status: 'downloading' as ImportJobStatus,
      });

      mockPrisma.importJob.findUnique.mockResolvedValue(failedJob as any);
      mockPrisma.importJob.findFirst.mockResolvedValue(runningJob as any);

      await expect(service.retryJob('failed-job', mockUser)).rejects.toThrow(
        BadRequestException
      );
      await expect(service.retryJob('failed-job', mockUser)).rejects.toThrow(
        'Another import job is already running'
      );
    });

    it('should retry cancelled job', async () => {
      const cancelledJob = createMockJob({
        id: 'cancelled-job',
        status: 'cancelled' as ImportJobStatus,
        currentPhase: 'download',
        completedAt: new Date(),
      });

      mockPrisma.importJob.findUnique.mockResolvedValue(cancelledJob as any);
      mockPrisma.importJob.findFirst.mockResolvedValue(null);
      mockPrisma.importJob.update.mockResolvedValue({
        ...cancelledJob,
        status: 'pending',
        completedAt: null,
      } as any);

      const result = await service.retryJob('cancelled-job', mockUser);

      expect(result.id).toBe('cancelled-job');
      expect(result.status).toBe('pending');
    });
  });

  describe('toResponseDto', () => {
    it('should convert BigInt fields to strings', () => {
      const job: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: { key: 'value' },
        status: 'completed' as ImportJobStatus,
        currentPhase: null,
        metadata: { info: 'test' },
        totalRows: BigInt(12345),
        processedRows: BigInt(12345),
        runId: BigInt(99),
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      const result = service.toResponseDto(job);

      expect(result.totalRows).toBe('12345');
      expect(result.processedRows).toBe('12345');
      expect(result.runId).toBe('99');
      expect(typeof result.totalRows).toBe('string');
      expect(typeof result.processedRows).toBe('string');
      expect(typeof result.runId).toBe('string');
    });

    it('should handle null runId', () => {
      const job: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'pending' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: null,
        completedAt: null,
      };

      const result = service.toResponseDto(job);

      expect(result.runId).toBeUndefined();
    });

    it('should preserve config and metadata as objects', () => {
      const job: ImportJob = {
        id: 'job-1',
        handlerType: 'test-handler',
        config: { sourceUrl: 'https://example.com' },
        status: 'completed' as ImportJobStatus,
        currentPhase: null,
        metadata: { downloadDuration: 123 },
        totalRows: BigInt(100),
        processedRows: BigInt(100),
        runId: BigInt(1),
        createdById: mockUser.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      const result = service.toResponseDto(job);

      expect(result.config).toEqual({ sourceUrl: 'https://example.com' });
      expect(result.metadata).toEqual({ downloadDuration: 123 });
    });
  });
});
