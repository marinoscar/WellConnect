import { Injectable, Logger } from '@nestjs/common';
import { chromium, Browser, Page, Download } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import { ImportPhase, ImportPhaseContext, ImportPhaseResult } from '../handlers/import-phase.interface';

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

    try {
      this.logger.log(`Starting download for job ${job.id}`);
      this.emitProgress(emitter, job.id, 'download', 0, 'Launching browser...');

      browser = await chromium.launch({ headless: true });
      const browserContext = await browser.newContext({ acceptDownloads: true });
      const page = await browserContext.newPage();

      this.emitProgress(emitter, job.id, 'download', 5, `Navigating to ${config.sourceUrl}`);
      await page.goto(config.sourceUrl, { waitUntil: 'networkidle' });

      // Find the download link
      const selector = config.downloadLinkText
        ? `a:has-text("${config.downloadLinkText}")`
        : config.downloadLinkSelector || 'a[href$=".zip"]';

      this.emitProgress(emitter, job.id, 'download', 10, 'Looking for download link...');
      await page.waitForSelector(selector, { timeout: 30000 });

      // Start download
      const downloadPromise = page.waitForEvent('download', {
        timeout: config.timeoutMs || 30 * 60 * 1000
      });

      await page.click(selector);
      this.emitProgress(emitter, job.id, 'download', 15, 'Download started...');

      const download = await downloadPromise;
      const suggestedFilename = download.suggestedFilename();
      const downloadPath = path.join(workDir, suggestedFilename);

      this.logger.log(`Downloading: ${suggestedFilename} to ${downloadPath}`);

      // Stream download with progress tracking
      const stream = await download.createReadStream();
      if (!stream) {
        throw new Error('Failed to create download stream');
      }

      const writeStream = fs.createWriteStream(downloadPath);
      let downloadedBytes = 0;
      let lastProgress = 15;

      stream.on('data', (chunk: Buffer) => {
        downloadedBytes += chunk.length;
        // Emit progress every ~10MB
        const progress = Math.min(90, 15 + Math.floor(downloadedBytes / (10 * 1024 * 1024)));
        if (progress > lastProgress) {
          lastProgress = progress;
          const mbDownloaded = (downloadedBytes / (1024 * 1024)).toFixed(1);
          this.emitProgress(emitter, job.id, 'download', progress, `Downloaded ${mbDownloaded} MB`);
        }
      });

      await new Promise<void>((resolve, reject) => {
        stream.pipe(writeStream);
        writeStream.on('finish', resolve);
        writeStream.on('error', reject);
        stream.on('error', reject);
      });

      // Verify download
      const stats = fs.statSync(downloadPath);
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
