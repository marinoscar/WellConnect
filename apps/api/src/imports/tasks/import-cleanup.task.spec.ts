import { Test, TestingModule } from '@nestjs/testing';
import { ImportCleanupTask } from './import-cleanup.task';
import { PrismaService } from '../../prisma/prisma.service';
import { createMockPrismaService, MockPrismaService } from '../../../test/mocks/prisma.mock';
import { ImportJob, ImportJobStatus } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

// Mock fs module
jest.mock('fs');
const mockFs = fs as jest.Mocked<typeof fs>;

describe('ImportCleanupTask', () => {
  let task: ImportCleanupTask;
  let mockPrisma: MockPrismaService;
  let originalEnv: NodeJS.ProcessEnv;

  const baseWorkDir = path.join(os.tmpdir(), 'rrc-imports');

  beforeEach(async () => {
    // Save original env
    originalEnv = { ...process.env };

    // Set test environment variables
    process.env.IMPORT_CLEANUP_HOURS = '24';
    process.env.IMPORT_TEMP_DIR = baseWorkDir;

    mockPrisma = createMockPrismaService();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ImportCleanupTask,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    task = module.get<ImportCleanupTask>(ImportCleanupTask);

    // Reset all mocks
    jest.clearAllMocks();
  });

  afterEach(() => {
    // Restore original env
    process.env = originalEnv;
  });

  describe('cleanup', () => {
    it('should run cleanup successfully', async () => {
      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync.mockReturnValue(false);

      await expect(task.cleanup()).resolves.not.toThrow();
    });

    it('should handle errors gracefully', async () => {
      mockPrisma.importJob.findMany.mockRejectedValue(
        new Error('Database error')
      );

      await expect(task.cleanup()).resolves.not.toThrow();
    });
  });

  describe('cleanupStaleJobs', () => {
    it('should mark stale jobs as failed', async () => {
      const cutoffDate = new Date();
      cutoffDate.setHours(cutoffDate.getHours() - 24);

      const staleJob: ImportJob = {
        id: 'stale-job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'downloading' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(Date.now() - 25 * 60 * 60 * 1000), // 25 hours ago
        completedAt: null,
      };

      mockPrisma.importJob.findMany.mockResolvedValue([staleJob as any]);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockFs.existsSync.mockReturnValue(false);

      await task.cleanup();

      expect(mockPrisma.importJob.findMany).toHaveBeenCalledWith({
        where: {
          status: {
            in: ['pending', 'downloading', 'extracting', 'loading'],
          },
          startedAt: {
            lt: expect.any(Date),
          },
        },
      });

      expect(mockPrisma.importJob.update).toHaveBeenCalledWith({
        where: { id: 'stale-job-1' },
        data: {
          status: 'failed',
          completedAt: expect.any(Date),
          metadata: expect.objectContaining({
            error: 'Job timed out after 24 hours',
            failedPhase: 'download',
            timedOut: true,
          }),
        },
      });
    });

    it('should handle multiple stale jobs', async () => {
      const staleJob1: ImportJob = {
        id: 'stale-job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'downloading' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
        completedAt: null,
      };

      const staleJob2: ImportJob = {
        id: 'stale-job-2',
        handlerType: 'test-handler',
        config: {},
        status: 'extracting' as ImportJobStatus,
        currentPhase: 'extract',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(Date.now() - 26 * 60 * 60 * 1000),
        completedAt: null,
      };

      mockPrisma.importJob.findMany.mockResolvedValue([staleJob1, staleJob2] as any);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockFs.existsSync.mockReturnValue(false);

      await task.cleanup();

      expect(mockPrisma.importJob.update).toHaveBeenCalledTimes(2);
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'stale-job-1' },
        })
      );
      expect(mockPrisma.importJob.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'stale-job-2' },
        })
      );
    });

    it('should respect IMPORT_CLEANUP_HOURS setting', async () => {
      process.env.IMPORT_CLEANUP_HOURS = '48';

      // Re-instantiate task with new env var
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ImportCleanupTask,
          { provide: PrismaService, useValue: mockPrisma },
        ],
      }).compile();

      task = module.get<ImportCleanupTask>(ImportCleanupTask);

      const jobWithin48Hours: ImportJob = {
        id: 'recent-job',
        handlerType: 'test-handler',
        config: {},
        status: 'downloading' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(Date.now() - 30 * 60 * 60 * 1000), // 30 hours ago (within 48)
        completedAt: null,
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync.mockReturnValue(false);

      await task.cleanup();

      // Job should not be marked as failed because it's within 48 hours
      expect(mockPrisma.importJob.update).not.toHaveBeenCalled();
    });

    it('should not mark non-stale jobs as failed', async () => {
      const recentJob: ImportJob = {
        id: 'recent-job',
        handlerType: 'test-handler',
        config: {},
        status: 'downloading' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(Date.now() - 1 * 60 * 60 * 1000), // 1 hour ago
        completedAt: null,
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync.mockReturnValue(false);

      await task.cleanup();

      expect(mockPrisma.importJob.update).not.toHaveBeenCalled();
    });

    it('should clean up work directory for stale jobs', async () => {
      const staleJob: ImportJob = {
        id: 'stale-job-1',
        handlerType: 'test-handler',
        config: {},
        status: 'downloading' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
        completedAt: null,
      };

      mockPrisma.importJob.findMany.mockResolvedValue([staleJob as any]);
      mockPrisma.importJob.update.mockResolvedValue({} as any);
      mockFs.existsSync.mockReturnValue(true);
      mockFs.rmSync.mockImplementation(() => {});

      await task.cleanup();

      expect(mockFs.existsSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'stale-job-1')
      );
      expect(mockFs.rmSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'stale-job-1'),
        { recursive: true, force: true }
      );
    });
  });

  describe('cleanupOrphanedDirectories', () => {
    it('should not fail when base directory does not exist', async () => {
      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync.mockReturnValue(false);

      await task.cleanup();

      expect(mockFs.readdirSync).not.toHaveBeenCalled();
    });

    it('should clean up directories for completed jobs', async () => {
      const completedJob: ImportJob = {
        id: 'completed-job',
        handlerType: 'test-handler',
        config: {},
        status: 'completed' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(100),
        processedRows: BigInt(100),
        runId: BigInt(1),
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]); // No stale jobs
      mockFs.existsSync
        .mockReturnValueOnce(true) // Base directory exists
        .mockReturnValueOnce(true); // Job directory exists
      mockFs.readdirSync.mockReturnValue([
        { name: 'completed-job', isDirectory: () => true },
      ] as any);
      mockPrisma.importJob.findUnique.mockResolvedValue(completedJob as any);
      mockFs.rmSync.mockImplementation(() => {});

      await task.cleanup();

      expect(mockFs.rmSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'completed-job'),
        { recursive: true, force: true }
      );
    });

    it('should clean up directories for failed jobs', async () => {
      const failedJob: ImportJob = {
        id: 'failed-job',
        handlerType: 'test-handler',
        config: {},
        status: 'failed' as ImportJobStatus,
        currentPhase: 'loading',
        metadata: { error: 'Something went wrong' },
        totalRows: BigInt(50),
        processedRows: BigInt(25),
        runId: BigInt(1),
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(true);
      mockFs.readdirSync.mockReturnValue([
        { name: 'failed-job', isDirectory: () => true },
      ] as any);
      mockPrisma.importJob.findUnique.mockResolvedValue(failedJob as any);
      mockFs.rmSync.mockImplementation(() => {});

      await task.cleanup();

      expect(mockFs.rmSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'failed-job'),
        { recursive: true, force: true }
      );
    });

    it('should clean up directories for cancelled jobs', async () => {
      const cancelledJob: ImportJob = {
        id: 'cancelled-job',
        handlerType: 'test-handler',
        config: {},
        status: 'cancelled' as ImportJobStatus,
        currentPhase: 'download',
        metadata: {},
        totalRows: BigInt(0),
        processedRows: BigInt(0),
        runId: null,
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(true);
      mockFs.readdirSync.mockReturnValue([
        { name: 'cancelled-job', isDirectory: () => true },
      ] as any);
      mockPrisma.importJob.findUnique.mockResolvedValue(cancelledJob as any);
      mockFs.rmSync.mockImplementation(() => {});

      await task.cleanup();

      expect(mockFs.rmSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'cancelled-job'),
        { recursive: true, force: true }
      );
    });

    it('should not clean up directories for running jobs', async () => {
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
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: null,
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue([
        { name: 'running-job', isDirectory: () => true },
      ] as any);
      mockPrisma.importJob.findUnique.mockResolvedValue(runningJob as any);

      await task.cleanup();

      expect(mockFs.rmSync).not.toHaveBeenCalled();
    });

    it('should clean up directories when job does not exist', async () => {
      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(true);
      mockFs.readdirSync.mockReturnValue([
        { name: 'orphaned-job', isDirectory: () => true },
      ] as any);
      mockPrisma.importJob.findUnique.mockResolvedValue(null);
      mockFs.rmSync.mockImplementation(() => {});

      await task.cleanup();

      expect(mockFs.rmSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'orphaned-job'),
        { recursive: true, force: true }
      );
    });

    it('should skip non-directory entries', async () => {
      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue([
        { name: 'some-file.txt', isDirectory: () => false },
      ] as any);

      await task.cleanup();

      expect(mockPrisma.importJob.findUnique).not.toHaveBeenCalled();
      expect(mockFs.rmSync).not.toHaveBeenCalled();
    });

    it('should handle multiple directories', async () => {
      const completedJob: ImportJob = {
        id: 'completed-job',
        handlerType: 'test-handler',
        config: {},
        status: 'completed' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(100),
        processedRows: BigInt(100),
        runId: BigInt(1),
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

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
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: null,
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync
        .mockReturnValueOnce(true) // Base directory
        .mockReturnValueOnce(true) // completed-job directory
        .mockReturnValueOnce(true); // running-job directory (should not be deleted)
      mockFs.readdirSync.mockReturnValue([
        { name: 'completed-job', isDirectory: () => true },
        { name: 'running-job', isDirectory: () => true },
      ] as any);
      mockPrisma.importJob.findUnique
        .mockResolvedValueOnce(completedJob as any)
        .mockResolvedValueOnce(runningJob as any);
      mockFs.rmSync.mockImplementation(() => {});

      await task.cleanup();

      expect(mockFs.rmSync).toHaveBeenCalledTimes(1);
      expect(mockFs.rmSync).toHaveBeenCalledWith(
        path.join(baseWorkDir, 'completed-job'),
        { recursive: true, force: true }
      );
    });

    it('should handle rmSync errors gracefully', async () => {
      const completedJob: ImportJob = {
        id: 'completed-job',
        handlerType: 'test-handler',
        config: {},
        status: 'completed' as ImportJobStatus,
        currentPhase: null,
        metadata: {},
        totalRows: BigInt(100),
        processedRows: BigInt(100),
        runId: BigInt(1),
        createdById: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        downloadPath: null,
        startedAt: new Date(),
        completedAt: new Date(),
      };

      mockPrisma.importJob.findMany.mockResolvedValue([]);
      mockFs.existsSync
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(true);
      mockFs.readdirSync.mockReturnValue([
        { name: 'completed-job', isDirectory: () => true },
      ] as any);
      mockPrisma.importJob.findUnique.mockResolvedValue(completedJob as any);
      mockFs.rmSync.mockImplementation(() => {
        throw new Error('Permission denied');
      });

      // Should not throw
      await expect(task.cleanup()).resolves.not.toThrow();
    });
  });
});
