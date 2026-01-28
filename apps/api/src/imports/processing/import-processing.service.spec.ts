import { Test, TestingModule } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ImportProcessingService } from './import-processing.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ImportHandlerRegistry } from '../handlers/import-handler.registry';
import { createMockPrismaService, MockPrismaService } from '../../../test/mocks/prisma.mock';
import { ImportJob, ImportJobStatus } from '@prisma/client';
import { ImportHandler } from '../handlers/import-handler.interface';
import { ImportPhase, ImportPhaseContext, ImportPhaseResult, ImportJobCheckpoint } from '../handlers/import-phase.interface';
import { IMPORT_EVENTS } from '../events/import-events';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// Mock fs module
jest.mock('fs');
const mockFs = fs as jest.Mocked<typeof fs>;

describe('ImportProcessingService', () => {
  let service: ImportProcessingService;
  let mockPrisma: MockPrismaService;
  let mockEmitter: jest.Mocked<EventEmitter2>;
  let mockHandlerRegistry: jest.Mocked<ImportHandlerRegistry>;
  let originalEnv: NodeJS.ProcessEnv;

  const baseWorkDir = path.join(os.tmpdir(), 'rrc-imports');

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
    createdById: 'user-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    startedAt: null,
    completedAt: null,
    ...overrides,
  });

  // Helper to create a mock phase
  const createMockPhase = (
    name: string,
    shouldSucceed = true,
    rollback?: (context: ImportPhaseContext) => Promise<void>,
  ): ImportPhase => ({
    name,
    description: `${name} phase`,
    execute: jest.fn().mockResolvedValue({
      success: shouldSucceed,
      message: shouldSucceed ? `${name} completed` : `${name} failed`,
      data: { phase: name },
    } as ImportPhaseResult),
    rollback: rollback ? jest.fn().mockImplementation(rollback) : undefined,
  });

  // Helper to create a mock handler
  const createMockHandler = (phases: ImportPhase[]): ImportHandler => ({
    type: 'test-handler',
    name: 'Test Handler',
    description: 'Test import handler',
    enabled: true,
    configSchema: {} as any,
    phases,
    getDefaultConfig: () => ({}),
    validatePrerequisites: jest.fn().mockResolvedValue(undefined),
    getInfo: () => ({
      type: 'test-handler',
      name: 'Test Handler',
      description: 'Test import handler',
      enabled: true,
    }),
  });

  beforeEach(async () => {
    // Save original env
    originalEnv = { ...process.env };
    process.env.IMPORT_TEMP_DIR = baseWorkDir;

    mockPrisma = createMockPrismaService();
    mockEmitter = {
      emit: jest.fn(),
    } as any;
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ImportProcessingService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: EventEmitter2, useValue: mockEmitter },
        { provide: ImportHandlerRegistry, useValue: mockHandlerRegistry },
      ],
    }).compile();

    service = module.get<ImportProcessingService>(ImportProcessingService);

    // Reset all mocks
    jest.clearAllMocks();

    // Setup default fs mock behavior
    mockFs.mkdirSync.mockImplementation(() => undefined);
  });

  afterEach(() => {
    // Restore original env
    process.env = originalEnv;
  });

  describe('processJob', () => {
    it('should throw error if job not found', async () => {
      mockPrisma.importJob.findUnique.mockResolvedValue(null);

      await expect(service.processJob('non-existent-job')).rejects.toThrow(
        'Job non-existent-job not found',
      );

      expect(mockPrisma.importJob.findUnique).toHaveBeenCalledWith({
        where: { id: 'non-existent-job' },
      });
    });

    it('should process job successfully with all phases', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const loadPhase = createMockPhase('load');
      const cleanupPhase = createMockPhase('cleanup');
      const handler = createMockHandler([downloadPhase, extractPhase, loadPhase, cleanupPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify all phases executed
      expect(downloadPhase.execute).toHaveBeenCalledTimes(1);
      expect(extractPhase.execute).toHaveBeenCalledTimes(1);
      expect(loadPhase.execute).toHaveBeenCalledTimes(1);
      expect(cleanupPhase.execute).toHaveBeenCalledTimes(1);

      // Verify job marked as completed
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'completed',
          completedAt: expect.any(Date),
        },
      });

      // Verify completion event emitted
      expect(mockEmitter.emit).toHaveBeenCalledWith(IMPORT_EVENTS.COMPLETE, {
        jobId: 'job-1',
        status: 'completed',
      });
    });

    it('should update job status to downloading when first phase is download', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const downloadPhase = createMockPhase('download');
      const handler = createMockHandler([downloadPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify status updated to 'downloading'
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'downloading',
          startedAt: expect.any(Date),
        },
      });
    });

    it('should update job status to extracting when first phase is extract', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([extractPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify status updated to 'extracting'
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'extracting',
          startedAt: expect.any(Date),
        },
      });
    });

    it('should update job status to loading when first phase is load', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const loadPhase = createMockPhase('load');
      const handler = createMockHandler([loadPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify status updated to 'loading'
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'loading',
          startedAt: expect.any(Date),
        },
      });
    });

    it('should update job status to cleanup when first phase is cleanup', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const cleanupPhase = createMockPhase('cleanup');
      const handler = createMockHandler([cleanupPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify status updated to 'cleanup'
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'cleanup',
          startedAt: expect.any(Date),
        },
      });
    });

    it('should throw error for unknown phase name', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const unknownPhase = createMockPhase('unknown-phase');
      const handler = createMockHandler([unknownPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await expect(service.processJob('job-1')).rejects.toThrow(
        'Unknown phase name: unknown-phase',
      );
    });

    it('should handle phase failure and mark job as failed', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const downloadPhase = createMockPhase('download');
      const failingPhase = createMockPhase('extract', false); // This phase will fail
      const handler = createMockHandler([downloadPhase, failingPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify job marked as failed
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'failed',
          completedAt: expect.any(Date),
          metadata: expect.objectContaining({
            error: 'Phase extract failed: extract failed',
            failedPhase: 'extract',
          }),
        },
      });

      // Verify failure event emitted
      expect(mockEmitter.emit).toHaveBeenCalledWith(IMPORT_EVENTS.COMPLETE, {
        jobId: 'job-1',
        status: 'failed',
        error: 'Phase extract failed: extract failed',
      });
    });

    it('should update current phase during processing', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([downloadPhase, extractPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify current phase updated for each phase
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { currentPhase: 'download' },
      });
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: { currentPhase: 'extract' },
      });
    });

    it('should emit phase start and complete events', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const downloadPhase = createMockPhase('download');
      const handler = createMockHandler([downloadPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify phase start event
      expect(mockEmitter.emit).toHaveBeenCalledWith(IMPORT_EVENTS.PHASE_START, {
        jobId: 'job-1',
        phase: 'download',
      });

      // Verify phase complete event
      expect(mockEmitter.emit).toHaveBeenCalledWith(IMPORT_EVENTS.PHASE_COMPLETE, {
        jobId: 'job-1',
        phase: 'download',
        result: {
          success: true,
          message: 'download completed',
          data: { phase: 'download' },
        },
      });
    });

    it('should pass previous result to next phase', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([downloadPhase, extractPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify extract phase received download phase result
      expect(extractPhase.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          job: mockJob,
          workDir: expect.stringContaining('job-1'),
          config: {},
        }),
        {
          success: true,
          message: 'download completed',
          data: { phase: 'download' },
        },
      );
    });

    it('should handle job cancellation before phase execution', async () => {
      const mockJob = createMockJob({ id: 'job-1', status: 'downloading' });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([downloadPhase, extractPhase]);

      // Mock findUnique sequence (includes saveCheckpoint fetch after each phase)
      mockPrisma.importJob.findUnique
        .mockResolvedValueOnce(mockJob as any) // Initial fetch
        .mockResolvedValueOnce({ ...mockJob, status: 'downloading' } as any) // checkCancelled before download
        .mockResolvedValueOnce({ ...mockJob, status: 'downloading' } as any) // saveCheckpoint fetch
        .mockResolvedValueOnce({ ...mockJob, status: 'downloading' } as any) // checkCancelled after download
        .mockResolvedValueOnce({ ...mockJob, status: 'cancelled' } as any); // checkCancelled before extract (cancelled)

      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify download phase executed
      expect(downloadPhase.execute).toHaveBeenCalledTimes(1);
      // Verify extract phase NOT executed (cancelled before it started)
      expect(extractPhase.execute).not.toHaveBeenCalled();

      // Verify cancellation event emitted
      expect(mockEmitter.emit).toHaveBeenCalledWith(IMPORT_EVENTS.COMPLETE, {
        jobId: 'job-1',
        status: 'cancelled',
        message: 'Cancelled before extract phase',
      });
    });

    it('should handle job cancellation during phase execution and call rollback', async () => {
      const mockJob = createMockJob({ id: 'job-1', status: 'downloading' });
      const rollbackFn = jest.fn().mockResolvedValue(undefined);
      const downloadPhase = createMockPhase('download', true, rollbackFn);
      const handler = createMockHandler([downloadPhase]);

      // Mock findUnique sequence (includes saveCheckpoint fetch after phase)
      mockPrisma.importJob.findUnique
        .mockResolvedValueOnce(mockJob as any) // Initial fetch
        .mockResolvedValueOnce({ ...mockJob, status: 'downloading' } as any) // checkCancelled before download
        .mockResolvedValueOnce({ ...mockJob, status: 'downloading' } as any) // saveCheckpoint fetch
        .mockResolvedValueOnce({ ...mockJob, status: 'cancelled' } as any); // checkCancelled after download (cancelled)

      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify rollback was called
      expect(rollbackFn).toHaveBeenCalledTimes(1);

      // Verify cancellation event emitted
      expect(mockEmitter.emit).toHaveBeenCalledWith(IMPORT_EVENTS.COMPLETE, {
        jobId: 'job-1',
        status: 'cancelled',
        message: 'Cancelled during download phase',
      });
    });

    it('should call rollback for all completed phases on failure', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const rollbackFn1 = jest.fn().mockResolvedValue(undefined);
      const rollbackFn2 = jest.fn().mockResolvedValue(undefined);
      const downloadPhase = createMockPhase('download', true, rollbackFn1);
      const extractPhase = createMockPhase('extract', true, rollbackFn2);
      const loadPhase = createMockPhase('load', false); // This phase fails
      const handler = createMockHandler([downloadPhase, extractPhase, loadPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify rollback called for extract and download (reverse order)
      expect(rollbackFn2).toHaveBeenCalledTimes(1);
      expect(rollbackFn1).toHaveBeenCalledTimes(1);

      // Verify they were called in reverse order
      const rollbackCalls = [rollbackFn2, rollbackFn1];
      for (let i = 0; i < rollbackCalls.length - 1; i++) {
        expect(rollbackCalls[i].mock.invocationCallOrder[0]).toBeLessThan(
          rollbackCalls[i + 1].mock.invocationCallOrder[0],
        );
      }
    });

    it('should create work directory for job', async () => {
      const mockJob = createMockJob({ id: 'job-123' });
      const downloadPhase = createMockPhase('download');
      const handler = createMockHandler([downloadPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-123');

      // Verify work directory created
      expect(mockFs.mkdirSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'job-123'),
        { recursive: true },
      );
    });

    it('should handle rollback errors gracefully', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const rollbackFn = jest.fn().mockRejectedValue(new Error('Rollback failed'));
      const downloadPhase = createMockPhase('download', true, rollbackFn);
      const loadPhase = createMockPhase('load', false); // This phase fails
      const handler = createMockHandler([downloadPhase, loadPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      // Should not throw even if rollback fails
      await expect(service.processJob('job-1')).resolves.not.toThrow();

      // Verify rollback was attempted
      expect(rollbackFn).toHaveBeenCalledTimes(1);
    });

    it('should include error stack in metadata on failure', async () => {
      const mockJob = createMockJob({ id: 'job-1' });
      const failingPhase = createMockPhase('download', false);
      const handler = createMockHandler([failingPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify metadata includes error stack
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          status: 'failed',
          completedAt: expect.any(Date),
          metadata: expect.objectContaining({
            error: 'Phase download failed: download failed',
            errorStack: expect.any(String),
            failedPhase: 'download',
          }),
        },
      });
    });

    it('should save checkpoint after each successful phase', async () => {
      const mockJob = createMockJob({ id: 'job-1', metadata: {} });
      const downloadPhase = createMockPhase('download');
      (downloadPhase.execute as jest.Mock).mockResolvedValue({
        success: true,
        message: 'download completed',
        data: { downloadPath: '/tmp/test.zip', fileSize: 1000 },
      });
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([downloadPhase, extractPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1');

      // Verify checkpoint saved after download phase
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'job-1' },
        data: {
          metadata: expect.objectContaining({
            checkpoint: expect.objectContaining({
              lastCompletedPhaseIndex: 0,
              lastCompletedPhaseName: 'download',
              phaseResults: expect.objectContaining({
                download: expect.objectContaining({
                  data: { downloadPath: '/tmp/test.zip', fileSize: 1000 },
                }),
              }),
            }),
          }),
        },
      });
    });

    it('should resume from checkpoint when resumeFromCheckpoint is true', async () => {
      const checkpoint: ImportJobCheckpoint = {
        lastCompletedPhaseIndex: 0,
        lastCompletedPhaseName: 'download',
        checkpointedAt: new Date().toISOString(),
        phaseResults: {
          download: {
            completedAt: new Date().toISOString(),
            data: { downloadPath: '/tmp/test.zip' },
          },
        },
        fileState: {
          downloadPath: '/tmp/test.zip',
          downloadFileSize: 1000,
        },
      };
      const mockJob = createMockJob({
        id: 'job-1',
        metadata: { checkpoint } as object,
      });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const loadPhase = createMockPhase('load');
      const cleanupPhase = createMockPhase('cleanup');
      const handler = createMockHandler([downloadPhase, extractPhase, loadPhase, cleanupPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      // Mock file exists for checkpoint validation
      mockFs.existsSync.mockReturnValue(true);
      mockFs.statSync.mockReturnValue({ size: 1000 } as any);

      await service.processJob('job-1', true);

      // Verify download phase NOT executed (skipped due to checkpoint)
      expect(downloadPhase.execute).not.toHaveBeenCalled();
      // Verify extract phase received the checkpoint data as previousResult
      expect(extractPhase.execute).toHaveBeenCalledWith(
        expect.objectContaining({ job: mockJob }),
        { success: true, data: { downloadPath: '/tmp/test.zip' } },
      );
      // Verify remaining phases executed
      expect(loadPhase.execute).toHaveBeenCalledTimes(1);
      expect(cleanupPhase.execute).toHaveBeenCalledTimes(1);
    });

    it('should fall back to fresh start when checkpoint file validation fails', async () => {
      const checkpoint: ImportJobCheckpoint = {
        lastCompletedPhaseIndex: 0,
        lastCompletedPhaseName: 'download',
        checkpointedAt: new Date().toISOString(),
        phaseResults: {
          download: {
            completedAt: new Date().toISOString(),
            data: { downloadPath: '/tmp/test.zip' },
          },
        },
        fileState: {
          downloadPath: '/tmp/test.zip',
          downloadFileSize: 1000,
        },
      };
      const mockJob = createMockJob({
        id: 'job-1',
        metadata: { checkpoint } as object,
      });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([downloadPhase, extractPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      // Mock file does NOT exist - checkpoint validation should fail
      mockFs.existsSync.mockReturnValue(false);

      await service.processJob('job-1', true);

      // Verify download phase WAS executed (fell back to fresh start)
      expect(downloadPhase.execute).toHaveBeenCalledTimes(1);
      expect(extractPhase.execute).toHaveBeenCalledTimes(1);
    });

    it('should fall back to fresh start when checkpoint file size mismatches', async () => {
      const checkpoint: ImportJobCheckpoint = {
        lastCompletedPhaseIndex: 0,
        lastCompletedPhaseName: 'download',
        checkpointedAt: new Date().toISOString(),
        phaseResults: {
          download: {
            completedAt: new Date().toISOString(),
            data: { downloadPath: '/tmp/test.zip' },
          },
        },
        fileState: {
          downloadPath: '/tmp/test.zip',
          downloadFileSize: 1000,
        },
      };
      const mockJob = createMockJob({
        id: 'job-1',
        metadata: { checkpoint } as object,
      });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([downloadPhase, extractPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      // Mock file exists but with wrong size
      mockFs.existsSync.mockReturnValue(true);
      mockFs.statSync.mockReturnValue({ size: 500 } as any); // Wrong size

      await service.processJob('job-1', true);

      // Verify download phase WAS executed (fell back to fresh start due to size mismatch)
      expect(downloadPhase.execute).toHaveBeenCalledTimes(1);
      expect(extractPhase.execute).toHaveBeenCalledTimes(1);
    });

    it('should start from beginning when no checkpoint exists and resumeFromCheckpoint is true', async () => {
      const mockJob = createMockJob({ id: 'job-1', metadata: {} });
      const downloadPhase = createMockPhase('download');
      const extractPhase = createMockPhase('extract');
      const handler = createMockHandler([downloadPhase, extractPhase]);

      mockPrisma.importJob.findUnique.mockResolvedValue(mockJob as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockHandlerRegistry.getOrThrow.mockReturnValue(handler);

      await service.processJob('job-1', true);

      // Verify both phases executed (no checkpoint to resume from)
      expect(downloadPhase.execute).toHaveBeenCalledTimes(1);
      expect(extractPhase.execute).toHaveBeenCalledTimes(1);
    });
  });
});
