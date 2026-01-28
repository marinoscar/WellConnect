import { Injectable, Logger } from '@nestjs/common';
import { chromium, Browser, Page, Download } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import { ImportPhase, ImportPhaseContext, ImportPhaseResult } from '../handlers/import-phase.interface';
import {
  BrowserLaunchError,
  NavigationError,
  SelectorTimeoutError,
  DownloadTimeoutError,
  DownloadStreamError,
  FileSystemError,
} from './playwright-download.errors';

export interface PlaywrightDownloadConfig {
  sourceUrl: string;
  downloadLinkSelector?: string;  // Default: a[href$=".zip"]
  downloadLinkText?: string;      // Alternative: match by text
  downloadFileName?: string;      // Expected filename
  timeoutMs?: number;             // Download timeout (default 30 min)
}

@Injectable()
export class PlaywrightDownloadPhase implements ImportPhase {
  readonly name = 'download';
  readonly description = 'Download file using headless browser';

  private readonly logger = new Logger(PlaywrightDownloadPhase.name);

  async execute(context: ImportPhaseContext): Promise<ImportPhaseResult> {
    const config = context.config as unknown as PlaywrightDownloadConfig;
    const { job, emitter, workDir } = context;

    let browser: Browser | null = null;
    let browserContext: any = null;
    let page: Page | null = null;

    try {
      this.logger.log(`Starting download for job ${job.id}`);
      this.emitProgress(emitter, job.id, 'download', 0, 'Launching browser...');

      // Launch browser
      try {
        browser = await chromium.launch({ headless: true });
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 0, `Browser launch failed: ${err.message}`);
        throw new BrowserLaunchError(err, { jobId: job.id });
      }

      // Create browser context
      this.emitProgress(emitter, job.id, 'download', 2, 'Creating browser context...');
      try {
        browserContext = await browser.newContext({ acceptDownloads: true });
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 2, `Context creation failed: ${err.message}`);
        throw new BrowserLaunchError(err, { jobId: job.id, phase: 'context creation' });
      }

      // Open new page
      this.emitProgress(emitter, job.id, 'download', 4, 'Opening new page...');
      try {
        page = await browserContext.newPage();
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 4, `Page creation failed: ${err.message}`);
        throw new BrowserLaunchError(err, { jobId: job.id, phase: 'page creation' });
      }

      // Navigate to URL
      this.emitProgress(emitter, job.id, 'download', 6, `Navigating to ${config.sourceUrl}...`);
      if (!page) {
        throw new BrowserLaunchError(new Error('Page is null'), { jobId: job.id, phase: 'navigation' });
      }
      try {
        await page.goto(config.sourceUrl, { waitUntil: 'networkidle' });
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 6, `Navigation failed: ${err.message}`);
        throw new NavigationError(config.sourceUrl, err, { jobId: job.id });
      }

      this.emitProgress(emitter, job.id, 'download', 8, 'Page loaded, waiting for content...');

      // Find the download link
      const selector = config.downloadLinkText
        ? `a:has-text("${config.downloadLinkText}")`
        : config.downloadLinkSelector || 'a[href$=".zip"]';

      this.emitProgress(emitter, job.id, 'download', 10, `Looking for download link (${selector})...`);
      const selectorTimeout = 30000;
      try {
        await page.waitForSelector(selector, { timeout: selectorTimeout });
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 10, `Selector not found: ${err.message}`);
        throw new SelectorTimeoutError(selector, config.sourceUrl, selectorTimeout, { jobId: job.id });
      }

      this.emitProgress(emitter, job.id, 'download', 12, 'Found download link, clicking...');

      // Start download
      const downloadTimeout = config.timeoutMs || 30 * 60 * 1000;
      const downloadPromise = page.waitForEvent('download', { timeout: downloadTimeout });

      this.emitProgress(emitter, job.id, 'download', 14, 'Waiting for download to start...');
      try {
        await page.click(selector);
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 14, `Click failed: ${err.message}`);
        throw new NavigationError(config.sourceUrl, err, { jobId: job.id, action: 'click', selector });
      }

      let download: Download;
      try {
        download = await downloadPromise;
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 14, `Download timeout: ${err.message}`);
        throw new DownloadTimeoutError(downloadTimeout, { jobId: job.id, selector });
      }

      const suggestedFilename = download.suggestedFilename();
      const downloadPath = path.join(workDir, suggestedFilename);

      this.logger.log(`Downloading: ${suggestedFilename} to ${downloadPath}`);
      this.emitProgress(emitter, job.id, 'download', 15, `Download started: ${suggestedFilename}`);

      // Stream download with progress tracking
      this.emitProgress(emitter, job.id, 'download', 16, 'Creating download stream...');
      let stream;
      try {
        stream = await download.createReadStream();
        if (!stream) {
          throw new Error('createReadStream returned null');
        }
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 16, `Stream creation failed: ${err.message}`);
        throw new DownloadStreamError(err, { jobId: job.id, fileName: suggestedFilename });
      }

      let writeStream;
      try {
        writeStream = fs.createWriteStream(downloadPath);
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 16, `Write stream creation failed: ${err.message}`);
        throw new FileSystemError('createWriteStream', downloadPath, err, { jobId: job.id });
      }

      let downloadedBytes = 0;
      let lastProgress = 17;

      stream.on('data', (chunk: Buffer) => {
        downloadedBytes += chunk.length;
        // Emit progress every ~5MB
        const progress = Math.min(90, 17 + Math.floor(downloadedBytes / (5 * 1024 * 1024)));
        if (progress > lastProgress) {
          lastProgress = progress;
          const mbDownloaded = (downloadedBytes / (1024 * 1024)).toFixed(1);
          // Use setImmediate to yield to event loop, allowing SSE events to flush
          setImmediate(() => {
            this.emitProgress(emitter, job.id, 'download', progress, `Downloaded ${mbDownloaded} MB`);
          });
        }
      });

      try {
        await new Promise<void>((resolve, reject) => {
          stream.pipe(writeStream);
          writeStream.on('finish', resolve);
          writeStream.on('error', reject);
          stream.on('error', reject);
        });
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', lastProgress, `Stream error: ${err.message}`);
        throw new DownloadStreamError(err, { jobId: job.id, fileName: suggestedFilename, downloadedBytes });
      }

      this.emitProgress(emitter, job.id, 'download', 95, 'Finalizing download...');

      // Verify download
      let stats;
      try {
        stats = fs.statSync(downloadPath);
      } catch (error) {
        const err = error as Error;
        this.emitProgress(emitter, job.id, 'download', 95, `File verification failed: ${err.message}`);
        throw new FileSystemError('statSync', downloadPath, err, { jobId: job.id });
      }

      this.logger.log(`Download complete: ${downloadPath} (${stats.size} bytes)`);
      this.emitProgress(emitter, job.id, 'download', 100, `Download complete: ${(stats.size / (1024 * 1024)).toFixed(1)} MB`);

      return {
        success: true,
        message: `Downloaded ${suggestedFilename}`,
        data: {
          downloadPath,
          fileName: suggestedFilename,
          fileSize: stats.size
        },
      };
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Download failed: ${err.message}`, err.stack);
      throw error;
    } finally {
      if (browser) {
        await browser.close();
      }
    }
  }

  async rollback(context: ImportPhaseContext): Promise<void> {
    // Clean up any partial downloads in workDir
    const { workDir } = context;
    if (fs.existsSync(workDir)) {
      const files = fs.readdirSync(workDir);
      for (const file of files) {
        if (file.endsWith('.zip') || file.endsWith('.crdownload')) {
          fs.unlinkSync(path.join(workDir, file));
        }
      }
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
