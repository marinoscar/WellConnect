import { Test, TestingModule } from '@nestjs/testing';
import { PlaywrightDownloadPhase } from './playwright-download.phase';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ImportPhaseContext } from '../handlers/import-phase.interface';
import { ImportJob } from '@prisma/client';
import {
  BrowserLaunchError,
  NavigationError,
  SelectorTimeoutError,
  DownloadTimeoutError,
  DownloadStreamError,
  FileSystemError,
} from './playwright-download.errors';
import { Readable, Writable } from 'stream';
import * as path from 'path';
import { EventEmitter } from 'events';

// Mock playwright - define mocks inline to avoid initialization issues
jest.mock('playwright', () => {
  const mockDownload = {
    suggestedFilename: jest.fn(),
    createReadStream: jest.fn(),
  };

  const mockPage = {
    goto: jest.fn(),
    waitForSelector: jest.fn(),
    click: jest.fn(),
    waitForEvent: jest.fn(),
  };

  const mockBrowserContext = {
    newPage: jest.fn(),
  };

  const mockBrowser = {
    newContext: jest.fn(),
    close: jest.fn(),
  };

  const mockChromium = {
    launch: jest.fn(),
  };

  return {
    chromium: mockChromium,
    __mocks: {
      mockDownload,
      mockPage,
      mockBrowserContext,
      mockBrowser,
      mockChromium,
    },
  };
});

// Mock fs - define inline to avoid initialization issues
jest.mock('fs', () => ({
  createWriteStream: jest.fn(),
  statSync: jest.fn(),
  existsSync: jest.fn(),
  readdirSync: jest.fn(),
  unlinkSync: jest.fn(),
  mkdirSync: jest.fn(),
}));

jest.mock('path');

describe('PlaywrightDownloadPhase', () => {
  let phase: PlaywrightDownloadPhase;
  let mockEmitter: EventEmitter2;
  let mockContext: ImportPhaseContext;

  // Get references to the mocks from the mocked modules
  const playwright = require('playwright');
  const { mockDownload, mockPage, mockBrowserContext, mockBrowser, mockChromium } = playwright.__mocks;
  const mockFs = require('fs');

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PlaywrightDownloadPhase],
    }).compile();

    phase = module.get<PlaywrightDownloadPhase>(PlaywrightDownloadPhase);
    mockEmitter = new EventEmitter2();

    const mockJob: ImportJob = {
      id: 'test-job-id',
      handlerType: 'test-handler',
      status: 'downloading',
      createdAt: new Date(),
      updatedAt: new Date(),
      startedAt: null,
      completedAt: null,
      config: {},
      metadata: null,
      currentPhase: null,
      currentFile: null,
      totalFiles: 0,
      processedFiles: 0,
      totalRows: BigInt(0),
      processedRows: BigInt(0),
      downloadPath: null,
      runId: null,
      createdById: 'user-id',
    };

    mockContext = {
      job: mockJob,
      emitter: mockEmitter,
      workDir: '/tmp/test-work-dir',
      config: {
        sourceUrl: 'https://example.com/download',
        downloadLinkSelector: 'a[href$=".zip"]',
        timeoutMs: 30000,
      },
    };

    // Reset mocks
    jest.clearAllMocks();

    // Default mock implementations
    mockChromium.launch.mockResolvedValue(mockBrowser);
    mockBrowser.newContext.mockResolvedValue(mockBrowserContext);
    mockBrowserContext.newPage.mockResolvedValue(mockPage);
    mockPage.goto.mockResolvedValue(null);
    mockPage.waitForSelector.mockResolvedValue(null);
    mockPage.click.mockResolvedValue(null);
    mockPage.waitForEvent.mockResolvedValue(mockDownload);
    mockDownload.suggestedFilename.mockReturnValue('test-file.zip');
    mockDownload.createReadStream.mockResolvedValue(new Readable({ read() {} }));

    // Create a proper writable stream mock
    const mockWriteStream = new Writable({
      write(chunk, encoding, callback) {
        callback();
      },
    });
    // Auto-finish the stream after a short delay
    process.nextTick(() => {
      mockWriteStream.emit('finish');
    });

    mockFs.createWriteStream.mockReturnValue(mockWriteStream);
    mockFs.statSync.mockReturnValue({ size: 1024000 });
    mockBrowser.close.mockResolvedValue(undefined);
    (path.join as jest.Mock).mockImplementation((...args) => args.join('/'));
  });

  describe('phase metadata', () => {
    it('should have correct phase name', () => {
      expect(phase.name).toBe('download');
    });

    it('should have descriptive description', () => {
      expect(phase.description).toBe('Download file using headless browser');
    });
  });

  describe('progress emission', () => {
    it('should emit progress in correct order', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      await phase.execute(mockContext);

      // Verify progress values in order
      const progressValues = progressEvents.map((e) => e.progress);
      expect(progressValues).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 15, 16, 95, 100]);
    });

    it('should include jobId in all progress events', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      await phase.execute(mockContext);

      progressEvents.forEach((event) => {
        expect(event.jobId).toBe('test-job-id');
      });
    });

    it('should include phase in all progress events', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      await phase.execute(mockContext);

      progressEvents.forEach((event) => {
        expect(event.phase).toBe('download');
      });
    });

    it('should include message in all progress events', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      await phase.execute(mockContext);

      progressEvents.forEach((event) => {
        expect(event.message).toBeDefined();
        expect(typeof event.message).toBe('string');
      });
    });

    it('should include timestamp in all progress events', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      await phase.execute(mockContext);

      progressEvents.forEach((event) => {
        expect(event.timestamp).toBeDefined();
        expect(typeof event.timestamp).toBe('string');
      });
    });

    it('should emit progress during download with data chunks', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      // Create a readable stream that emits large data chunks
      const mockStream = new Readable({
        read() {
          // Don't push immediately - let the test control timing
        },
      });

      mockDownload.createReadStream.mockResolvedValue(mockStream);

      // Create a proper writable stream mock that accepts data
      const mockWriteStream = new Writable({
        write(chunk, encoding, callback) {
          callback();
        },
      });

      mockFs.createWriteStream.mockReturnValue(mockWriteStream);

      // Execute and emit data chunks after stream is set up
      const executePromise = phase.execute(mockContext);

      // Give time for setup, then emit large chunks
      await new Promise(resolve => setTimeout(resolve, 10));
      mockStream.push(Buffer.alloc(5 * 1024 * 1024)); // 5MB
      mockStream.push(Buffer.alloc(5 * 1024 * 1024)); // 5MB
      mockStream.push(null); // End stream

      // Wait for finish event
      await new Promise(resolve => setTimeout(resolve, 10));
      mockWriteStream.emit('finish');

      await executePromise;

      // Should have intermediate progress between 16 and 95
      const progressValues = progressEvents.map((e) => e.progress);
      const intermediateProgress = progressValues.filter((p) => p > 16 && p < 95);
      expect(intermediateProgress.length).toBeGreaterThan(0);
    });
  });

  describe('success path', () => {
    it('should successfully download file and return correct result structure', async () => {
      const result = await phase.execute(mockContext);

      expect(result.success).toBe(true);
      expect(result.message).toContain('test-file.zip');
      expect(result.data).toEqual({
        downloadPath: '/tmp/test-work-dir/test-file.zip',
        fileName: 'test-file.zip',
        fileSize: 1024000,
      });
    });

    it('should close browser in finally block on success', async () => {
      await phase.execute(mockContext);

      expect(mockBrowser.close).toHaveBeenCalledTimes(1);
    });

    it('should navigate to correct URL', async () => {
      await phase.execute(mockContext);

      expect(mockPage.goto).toHaveBeenCalledWith(
        'https://example.com/download',
        { waitUntil: 'networkidle' }
      );
    });

    it('should use custom download link selector when provided', async () => {
      mockContext.config = {
        ...mockContext.config,
        downloadLinkSelector: 'a.download-button',
      };

      await phase.execute(mockContext);

      expect(mockPage.waitForSelector).toHaveBeenCalledWith(
        'a.download-button',
        { timeout: 30000 }
      );
    });

    it('should use downloadLinkText when provided', async () => {
      mockContext.config = {
        ...mockContext.config,
        downloadLinkText: 'Download Full Dataset',
      };

      await phase.execute(mockContext);

      expect(mockPage.waitForSelector).toHaveBeenCalledWith(
        'a:has-text("Download Full Dataset")',
        { timeout: 30000 }
      );
    });

    it('should use default selector when none provided', async () => {
      mockContext.config = {
        sourceUrl: 'https://example.com/download',
        timeoutMs: 30000,
      };

      await phase.execute(mockContext);

      expect(mockPage.waitForSelector).toHaveBeenCalledWith(
        'a[href$=".zip"]',
        { timeout: 30000 }
      );
    });

    it('should use custom download timeout when provided', async () => {
      mockContext.config = {
        ...mockContext.config,
        timeoutMs: 60000,
      };

      await phase.execute(mockContext);

      expect(mockPage.waitForEvent).toHaveBeenCalledWith(
        'download',
        { timeout: 60000 }
      );
    });

    it('should use default timeout when not provided', async () => {
      mockContext.config = {
        sourceUrl: 'https://example.com/download',
      };

      await phase.execute(mockContext);

      expect(mockPage.waitForEvent).toHaveBeenCalledWith(
        'download',
        { timeout: 30 * 60 * 1000 }
      );
    });
  });

  describe('error scenarios', () => {
    it('should throw BrowserLaunchError when chromium.launch rejects', async () => {
      const originalError = new Error('Launch failed');
      mockChromium.launch.mockRejectedValue(originalError);

      await expect(phase.execute(mockContext)).rejects.toThrow(BrowserLaunchError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(BrowserLaunchError);
        expect((error as BrowserLaunchError).phase).toBe('download');
        expect((error as BrowserLaunchError).context.jobId).toBe('test-job-id');
        expect((error as BrowserLaunchError).message).toContain('Launch failed');
      }
    });

    it('should emit progress before throwing BrowserLaunchError', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockChromium.launch.mockRejectedValue(new Error('Launch failed'));

      await expect(phase.execute(mockContext)).rejects.toThrow(BrowserLaunchError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Browser launch failed'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw BrowserLaunchError when browser.newContext rejects', async () => {
      const originalError = new Error('Context creation failed');
      mockBrowser.newContext.mockRejectedValue(originalError);

      await expect(phase.execute(mockContext)).rejects.toThrow(BrowserLaunchError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(BrowserLaunchError);
        expect((error as BrowserLaunchError).phase).toBe('download');
        expect((error as BrowserLaunchError).context.jobId).toBe('test-job-id');
        expect((error as BrowserLaunchError).context.phase).toBe('context creation');
        expect((error as BrowserLaunchError).message).toContain('Context creation failed');
      }
    });

    it('should emit progress before throwing BrowserLaunchError for context', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockBrowser.newContext.mockRejectedValue(new Error('Context creation failed'));

      await expect(phase.execute(mockContext)).rejects.toThrow(BrowserLaunchError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Context creation failed'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw BrowserLaunchError when browserContext.newPage rejects', async () => {
      const originalError = new Error('Page creation failed');
      mockBrowserContext.newPage.mockRejectedValue(originalError);

      await expect(phase.execute(mockContext)).rejects.toThrow(BrowserLaunchError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(BrowserLaunchError);
        expect((error as BrowserLaunchError).phase).toBe('download');
        expect((error as BrowserLaunchError).context.jobId).toBe('test-job-id');
        expect((error as BrowserLaunchError).context.phase).toBe('page creation');
        expect((error as BrowserLaunchError).message).toContain('Page creation failed');
      }
    });

    it('should emit progress before throwing BrowserLaunchError for page', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockBrowserContext.newPage.mockRejectedValue(new Error('Page creation failed'));

      await expect(phase.execute(mockContext)).rejects.toThrow(BrowserLaunchError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Page creation failed'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw NavigationError when page.goto rejects', async () => {
      const originalError = new Error('Navigation timeout');
      mockPage.goto.mockRejectedValue(originalError);

      await expect(phase.execute(mockContext)).rejects.toThrow(NavigationError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(NavigationError);
        expect((error as NavigationError).phase).toBe('download');
        expect((error as NavigationError).context.jobId).toBe('test-job-id');
        expect((error as NavigationError).context.url).toBe('https://example.com/download');
        expect((error as NavigationError).message).toContain('https://example.com/download');
        expect((error as NavigationError).message).toContain('Navigation timeout');
      }
    });

    it('should emit progress before throwing NavigationError', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockPage.goto.mockRejectedValue(new Error('Navigation timeout'));

      await expect(phase.execute(mockContext)).rejects.toThrow(NavigationError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Navigation failed'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw SelectorTimeoutError when page.waitForSelector rejects', async () => {
      const originalError = new Error('Timeout');
      mockPage.waitForSelector.mockRejectedValue(originalError);

      await expect(phase.execute(mockContext)).rejects.toThrow(SelectorTimeoutError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(SelectorTimeoutError);
        expect((error as SelectorTimeoutError).phase).toBe('download');
        expect((error as SelectorTimeoutError).context.jobId).toBe('test-job-id');
        expect((error as SelectorTimeoutError).context.selector).toBe('a[href$=".zip"]');
        expect((error as SelectorTimeoutError).context.timeout).toBe(30000);
        expect((error as SelectorTimeoutError).message).toContain('a[href$=".zip"]');
        expect((error as SelectorTimeoutError).message).toContain('30000ms');
      }
    });

    it('should emit progress before throwing SelectorTimeoutError', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockPage.waitForSelector.mockRejectedValue(new Error('Timeout'));

      await expect(phase.execute(mockContext)).rejects.toThrow(SelectorTimeoutError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Selector not found'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw DownloadTimeoutError when page.waitForEvent rejects', async () => {
      const originalError = new Error('Download timeout');
      mockPage.waitForEvent.mockRejectedValue(originalError);

      await expect(phase.execute(mockContext)).rejects.toThrow(DownloadTimeoutError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(DownloadTimeoutError);
        expect((error as DownloadTimeoutError).phase).toBe('download');
        expect((error as DownloadTimeoutError).context.jobId).toBe('test-job-id');
        expect((error as DownloadTimeoutError).context.timeout).toBe(30000);
        expect((error as DownloadTimeoutError).context.selector).toBe('a[href$=".zip"]');
        expect((error as DownloadTimeoutError).message).toContain('30000ms');
      }
    });

    it('should emit progress before throwing DownloadTimeoutError', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockPage.waitForEvent.mockRejectedValue(new Error('Download timeout'));

      await expect(phase.execute(mockContext)).rejects.toThrow(DownloadTimeoutError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Download timeout'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw DownloadStreamError when download.createReadStream returns null', async () => {
      mockDownload.createReadStream.mockResolvedValue(null);

      await expect(phase.execute(mockContext)).rejects.toThrow(DownloadStreamError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(DownloadStreamError);
        expect((error as DownloadStreamError).phase).toBe('download');
        expect((error as DownloadStreamError).context.jobId).toBe('test-job-id');
        expect((error as DownloadStreamError).context.fileName).toBe('test-file.zip');
        expect((error as DownloadStreamError).message).toContain('createReadStream returned null');
      }
    });

    it('should emit progress before throwing DownloadStreamError for null stream', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockDownload.createReadStream.mockResolvedValue(null);

      await expect(phase.execute(mockContext)).rejects.toThrow(DownloadStreamError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Stream creation failed'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw DownloadStreamError when stream pipe errors', async () => {
      // Create a stream that will emit an error
      let mockStream: Readable;
      mockDownload.createReadStream.mockImplementation(async () => {
        mockStream = new Readable({
          read() {
            // Emit error immediately when read is called
            process.nextTick(() => {
              this.emit('error', new Error('Stream read error'));
            });
          },
        });
        return mockStream;
      });

      // Create a writable stream that will receive the pipe
      const mockWriteStream = new Writable({
        write(chunk, encoding, callback) {
          callback();
        },
      });

      mockFs.createWriteStream.mockReturnValue(mockWriteStream);

      await expect(phase.execute(mockContext)).rejects.toThrow(DownloadStreamError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(DownloadStreamError);
        expect((error as DownloadStreamError).phase).toBe('download');
        expect((error as DownloadStreamError).context.jobId).toBe('test-job-id');
        expect((error as DownloadStreamError).context.fileName).toBe('test-file.zip');
        expect((error as DownloadStreamError).message).toContain('Stream read error');
      }
    });

    it('should emit progress before throwing DownloadStreamError for pipe error', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      // Create a stream that will emit an error
      mockDownload.createReadStream.mockImplementation(async () => {
        const mockStream = new Readable({
          read() {
            process.nextTick(() => {
              this.emit('error', new Error('Stream read error'));
            });
          },
        });
        return mockStream;
      });

      // Create a writable stream
      const mockWriteStream = new Writable({
        write(chunk, encoding, callback) {
          callback();
        },
      });

      mockFs.createWriteStream.mockReturnValue(mockWriteStream);

      await expect(phase.execute(mockContext)).rejects.toThrow(DownloadStreamError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Stream error'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw FileSystemError when fs.createWriteStream fails', async () => {
      const originalError = new Error('Permission denied');
      mockFs.createWriteStream.mockImplementation(() => {
        throw originalError;
      });

      await expect(phase.execute(mockContext)).rejects.toThrow(FileSystemError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(FileSystemError);
        expect((error as FileSystemError).phase).toBe('download');
        expect((error as FileSystemError).context.jobId).toBe('test-job-id');
        expect((error as FileSystemError).context.operation).toBe('createWriteStream');
        expect((error as FileSystemError).context.path).toContain('test-file.zip');
        expect((error as FileSystemError).message).toContain('createWriteStream');
        expect((error as FileSystemError).message).toContain('Permission denied');
      }
    });

    it('should emit progress before throwing FileSystemError for write stream', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockFs.createWriteStream.mockImplementation(() => {
        throw new Error('Permission denied');
      });

      await expect(phase.execute(mockContext)).rejects.toThrow(FileSystemError);

      const errorProgress = progressEvents.find((e) => e.message.includes('Write stream creation failed'));
      expect(errorProgress).toBeDefined();
    });

    it('should throw FileSystemError when fs.statSync fails', async () => {
      const originalError = new Error('File not found');

      // Create a stream that completes successfully
      mockDownload.createReadStream.mockImplementation(async () => {
        const mockStream = new Readable({
          read() {
            this.push(null); // End immediately
          },
        });
        return mockStream;
      });

      // Create a writable stream that finishes successfully
      const mockWriteStream = new Writable({
        write(chunk, encoding, callback) {
          callback();
        },
      });

      mockFs.createWriteStream.mockReturnValue(mockWriteStream);

      // Emit finish event after a short delay
      process.nextTick(() => {
        mockWriteStream.emit('finish');
      });

      // Fail only on statSync
      mockFs.statSync.mockImplementation(() => {
        throw originalError;
      });

      await expect(phase.execute(mockContext)).rejects.toThrow(FileSystemError);

      try {
        await phase.execute(mockContext);
      } catch (error) {
        expect(error).toBeInstanceOf(FileSystemError);
        expect((error as FileSystemError).phase).toBe('download');
        expect((error as FileSystemError).context.jobId).toBe('test-job-id');
        expect((error as FileSystemError).context.operation).toBe('statSync');
        expect((error as FileSystemError).message).toContain('statSync');
        expect((error as FileSystemError).message).toContain('File not found');
      }
    });

    it('should emit progress before throwing FileSystemError for statSync', async () => {
      const progressEvents: any[] = [];
      mockEmitter.on('import.progress', (event) => {
        progressEvents.push(event);
      });

      mockFs.statSync.mockImplementation(() => {
        throw new Error('File not found');
      });

      await expect(phase.execute(mockContext)).rejects.toThrow(FileSystemError);

      const errorProgress = progressEvents.find((e) => e.message.includes('File verification failed'));
      expect(errorProgress).toBeDefined();
    });

    it('should close browser in finally block on error', async () => {
      mockPage.goto.mockRejectedValue(new Error('Navigation failed'));

      await expect(phase.execute(mockContext)).rejects.toThrow();

      expect(mockBrowser.close).toHaveBeenCalledTimes(1);
    });

    it('should not throw if browser is null in finally block', async () => {
      mockChromium.launch.mockRejectedValue(new Error('Launch failed'));

      await expect(phase.execute(mockContext)).rejects.toThrow(BrowserLaunchError);

      // Should not throw when browser is null
      expect(mockBrowser.close).not.toHaveBeenCalled();
    });
  });

  describe('rollback', () => {
    it('should clean up .zip files in workDir', async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue(['file1.zip', 'file2.txt', 'file3.zip']);

      await phase.rollback(mockContext);

      expect(mockFs.unlinkSync).toHaveBeenCalledTimes(2);
      expect(mockFs.unlinkSync).toHaveBeenCalledWith('/tmp/test-work-dir/file1.zip');
      expect(mockFs.unlinkSync).toHaveBeenCalledWith('/tmp/test-work-dir/file3.zip');
      expect(mockFs.unlinkSync).not.toHaveBeenCalledWith('/tmp/test-work-dir/file2.txt');
    });

    it('should clean up .crdownload files in workDir', async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue(['partial.crdownload', 'file.txt', 'another.crdownload']);

      await phase.rollback(mockContext);

      expect(mockFs.unlinkSync).toHaveBeenCalledTimes(2);
      expect(mockFs.unlinkSync).toHaveBeenCalledWith('/tmp/test-work-dir/partial.crdownload');
      expect(mockFs.unlinkSync).toHaveBeenCalledWith('/tmp/test-work-dir/another.crdownload');
      expect(mockFs.unlinkSync).not.toHaveBeenCalledWith('/tmp/test-work-dir/file.txt');
    });

    it('should clean up both .zip and .crdownload files', async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue(['data.zip', 'partial.crdownload', 'readme.txt']);

      await phase.rollback(mockContext);

      expect(mockFs.unlinkSync).toHaveBeenCalledTimes(2);
      expect(mockFs.unlinkSync).toHaveBeenCalledWith('/tmp/test-work-dir/data.zip');
      expect(mockFs.unlinkSync).toHaveBeenCalledWith('/tmp/test-work-dir/partial.crdownload');
    });

    it('should handle non-existent workDir gracefully', async () => {
      mockFs.existsSync.mockReturnValue(false);

      await expect(phase.rollback(mockContext)).resolves.toBeUndefined();

      expect(mockFs.readdirSync).not.toHaveBeenCalled();
      expect(mockFs.unlinkSync).not.toHaveBeenCalled();
    });

    it('should handle empty workDir gracefully', async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue([]);

      await expect(phase.rollback(mockContext)).resolves.toBeUndefined();

      expect(mockFs.unlinkSync).not.toHaveBeenCalled();
    });

    it('should not clean up files without .zip or .crdownload extension', async () => {
      mockFs.existsSync.mockReturnValue(true);
      mockFs.readdirSync.mockReturnValue(['file.txt', 'file.json', 'file.csv', 'file.dsv']);

      await phase.rollback(mockContext);

      expect(mockFs.unlinkSync).not.toHaveBeenCalled();
    });
  });
});
