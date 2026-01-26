import { Command } from 'commander';
import { apiRequest } from '../lib/api-client.js';
import * as output from '../utils/output.js';
import chalk from 'chalk';

interface Handler {
  type: string;
  name: string;
  description: string;
  enabled: boolean;
}

interface HandlersResponse {
  data: {
    handlers: Handler[];
  };
}

interface ImportJob {
  id: string;
  handlerType: string;
  status: string;
  currentPhase?: string;
  processedFiles: number;
  totalFiles: number;
  processedRows: number;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  metadata?: {
    error?: string;
  };
}

interface JobResponse {
  data: ImportJob;
}

interface JobListResponse {
  data: {
    data: ImportJob[];
    total: number;
  };
}

interface ListOptions {
  handler?: string;
  status?: string;
  limit?: string;
}

interface StartOptions {
  handler?: string;
  config?: string;
  follow?: boolean;
}

interface StatusOptions {
  // Empty for now
}

interface LogsOptions {
  follow?: boolean;
}

interface RetryOptions {
  follow?: boolean;
}

interface CancelOptions {
  // Empty for now
}

/**
 * Get status color based on job status
 */
function getStatusColor(status: string) {
  switch (status) {
    case 'completed':
      return chalk.green;
    case 'failed':
      return chalk.red;
    case 'cancelled':
      return chalk.yellow;
    case 'pending':
      return chalk.gray;
    default:
      return chalk.blue; // running states
  }
}

/**
 * Follow job progress via SSE stream
 */
async function followJob(jobId: string, keepOpen = false): Promise<void> {
  // First check job status
  const statusResponse = await apiRequest(`/imports/jobs/${jobId}`);

  if (!statusResponse.ok) {
    throw new Error('Failed to get job status');
  }

  const jobResult = (await statusResponse.json()) as JobResponse;
  const job = jobResult.data;

  const runningStatuses = [
    'pending',
    'downloading',
    'extracting',
    'loading',
    'cleanup',
  ];
  if (!runningStatuses.includes(job.status)) {
    output.info(`Job ${jobId} is ${job.status}, not streaming`);
    return;
  }

  // Connect to SSE stream
  const EventSourceModule = await import('eventsource');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const EventSource = (EventSourceModule as any).default || EventSourceModule;

  // Get base URL from apiRequest - need to extract it
  const config = await import('../utils/config.js');
  const baseUrl = config.config.apiUrl;
  const url = `${baseUrl}/imports/jobs/${jobId}/stream`;

  // Get auth token
  const authStore = await import('../lib/auth-store.js');
  const tokens = authStore.loadTokens();

  if (!tokens) {
    throw new Error('Not authenticated');
  }

  const es = new EventSource(url, {
    headers: {
      Authorization: `Bearer ${tokens.accessToken}`,
    },
  });

  es.addEventListener('progress', (event: any) => {
    const data = JSON.parse(event.data);
    const timestamp = new Date(data.timestamp).toLocaleTimeString();
    console.log(
      `[${timestamp}] ${data.phase}: ${data.message} (${data.progress}%)`
    );
  });

  es.addEventListener('phase_start', (event: any) => {
    const data = JSON.parse(event.data);
    console.log(chalk.cyan(`\n→ Starting phase: ${data.phase}\n`));
  });

  es.addEventListener('phase_complete', (event: any) => {
    const data = JSON.parse(event.data);
    console.log(chalk.green(`✓ Completed phase: ${data.phase}\n`));
  });

  es.addEventListener('complete', (event: any) => {
    const data = JSON.parse(event.data);
    if (data.status === 'completed') {
      console.log(chalk.green.bold('\n✓ Import completed successfully!'));
    } else if (data.status === 'failed') {
      console.log(chalk.red.bold(`\n✗ Import failed: ${data.error}`));
    } else {
      console.log(chalk.yellow.bold(`\n⚠ Import ${data.status}`));
    }

    if (!keepOpen) {
      es.close();
      process.exit(data.status === 'completed' ? 0 : 1);
    }
  });

  es.onerror = (error: any) => {
    output.error('SSE connection error');
    es.close();
  };

  // Handle Ctrl+C
  process.on('SIGINT', () => {
    output.info('\nDisconnecting...');
    es.close();
    process.exit(0);
  });
}

/**
 * List available import handlers
 */
async function listHandlers(): Promise<void> {
  const response = await apiRequest('/imports/handlers');

  if (!response.ok) {
    throw new Error('Failed to fetch handlers');
  }

  const result = (await response.json()) as HandlersResponse;
  const handlers = result.data.handlers;

  if (handlers.length === 0) {
    output.info('No import handlers available');
    return;
  }

  output.blank();
  output.bold('Available Import Handlers:');
  output.blank();

  handlers.forEach((h) => {
    const status = h.enabled ? chalk.green('enabled') : chalk.gray('disabled');
    console.log(`  ${chalk.bold(h.type)}  ${status}`);
    console.log(`    ${chalk.gray(h.name)}`);
    console.log(`    ${chalk.gray(h.description)}`);
    output.blank();
  });
}

/**
 * Start a new import job
 */
async function startImport(options: StartOptions): Promise<void> {
  // If no handler specified, list available handlers
  if (!options.handler) {
    const response = await apiRequest('/imports/handlers');

    if (!response.ok) {
      throw new Error('Failed to fetch handlers');
    }

    const result = (await response.json()) as HandlersResponse;
    const handlers = result.data.handlers.filter((h) => h.enabled);

    if (handlers.length === 0) {
      output.error('No handlers available');
      return;
    }

    output.blank();
    output.info('No handler specified. Available handlers:');
    handlers.forEach((h) => output.info(`  --handler ${h.type}`));
    return;
  }

  const payload: any = { handlerType: options.handler };
  if (options.config) {
    payload.config = JSON.parse(options.config);
  }

  const response = await apiRequest('/imports/jobs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const error = (await response.json()) as any;
    throw new Error(error.message || 'Failed to start import');
  }

  const result = (await response.json()) as JobResponse;
  const job = result.data;

  output.success(`Import job created: ${job.id}`);
  output.keyValue('Handler', job.handlerType);
  output.keyValue('Status', job.status);

  if (options.follow) {
    output.blank();
    output.info('Following job progress...');
    output.blank();
    await followJob(job.id);
  }
}

/**
 * List import jobs
 */
async function listJobs(options: ListOptions): Promise<void> {
  const params = new URLSearchParams();
  if (options.handler) params.append('handlerType', options.handler);
  if (options.status) params.append('status', options.status);
  params.append('limit', options.limit || '10');

  const response = await apiRequest(`/imports/jobs?${params}`);

  if (!response.ok) {
    throw new Error('Failed to list jobs');
  }

  const result = (await response.json()) as JobListResponse;
  const jobs = result.data.data;
  const total = result.data.total;

  if (jobs.length === 0) {
    output.info('No import jobs found');
    return;
  }

  output.blank();
  output.bold(`Import Jobs (${jobs.length} of ${total}):`);
  output.blank();

  jobs.forEach((job) => {
    const statusColor = getStatusColor(job.status);
    const id = job.id.substring(0, 8);
    const created = new Date(job.createdAt).toLocaleString();

    console.log(
      `  ${chalk.bold(id)}  ${statusColor(job.status.padEnd(12))}  ${job.handlerType}`
    );
    console.log(`    Created: ${created}`);
    if (job.currentPhase) {
      console.log(
        `    Phase: ${job.currentPhase} (${job.processedFiles}/${job.totalFiles} files)`
      );
    }
    output.blank();
  });
}

/**
 * Get detailed job status
 */
async function getJobStatus(jobId: string, options: StatusOptions): Promise<void> {
  const response = await apiRequest(`/imports/jobs/${jobId}`);

  if (!response.ok) {
    throw new Error('Failed to get job status');
  }

  const result = (await response.json()) as JobResponse;
  const job = result.data;

  output.blank();
  output.bold('Import Job Details:');
  output.blank();
  output.keyValue('ID', job.id);
  output.keyValue('Handler', job.handlerType);
  console.log(`  ${chalk.dim('Status:')} ${getStatusColor(job.status)(job.status)}`);
  output.keyValue('Phase', job.currentPhase || 'N/A');
  output.keyValue('Files', `${job.processedFiles}/${job.totalFiles}`);
  output.keyValue('Rows', job.processedRows.toString());
  output.keyValue('Created', new Date(job.createdAt).toLocaleString());
  if (job.startedAt) {
    output.keyValue('Started', new Date(job.startedAt).toLocaleString());
  }
  if (job.completedAt) {
    output.keyValue('Completed', new Date(job.completedAt).toLocaleString());
  }
  if (job.metadata?.error) {
    console.log(`  ${chalk.dim('Error:')} ${chalk.red(job.metadata.error)}`);
  }
  output.blank();
}

/**
 * Stream job logs
 */
async function streamLogs(jobId: string, options: LogsOptions): Promise<void> {
  await followJob(jobId, options.follow);
}

/**
 * Retry a failed job
 */
async function retryJob(jobId: string, options: RetryOptions): Promise<void> {
  const response = await apiRequest(`/imports/jobs/${jobId}/retry`, {
    method: 'POST',
  });

  if (!response.ok) {
    const error = (await response.json()) as any;
    throw new Error(error.message || 'Failed to retry job');
  }

  const result = (await response.json()) as JobResponse;
  const job = result.data;

  output.success(`Retry job created: ${job.id}`);

  if (options.follow) {
    output.blank();
    output.info('Following job progress...');
    output.blank();
    await followJob(job.id);
  }
}

/**
 * Cancel a running job
 */
async function cancelJob(jobId: string, options: CancelOptions): Promise<void> {
  const response = await apiRequest(`/imports/jobs/${jobId}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    const error = (await response.json()) as any;
    throw new Error(error.message || 'Failed to cancel job');
  }

  output.success(`Job ${jobId} cancelled`);
}

/**
 * Register importer commands with Commander
 */
export function registerImporterCommands(program: Command): void {
  const importerCmd = program
    .command('importer')
    .description('Manage data imports');

  // List handlers
  importerCmd
    .command('handlers')
    .description('List available import handlers')
    .action(async () => {
      try {
        await listHandlers();
      } catch (error) {
        output.error((error as Error).message);
        process.exit(1);
      }
    });

  // Start import
  importerCmd
    .command('start')
    .description('Start a new import job')
    .option('-t, --handler <type>', 'Handler type (e.g., texas-rrc-pdq)')
    .option('-c, --config <json>', 'JSON configuration override')
    .option('-f, --follow', 'Follow the job progress after starting')
    .action(async (options: StartOptions) => {
      try {
        await startImport(options);
      } catch (error) {
        output.error((error as Error).message);
        process.exit(1);
      }
    });

  // List jobs
  importerCmd
    .command('list')
    .description('List import jobs')
    .option('-t, --handler <type>', 'Filter by handler type')
    .option('-s, --status <status>', 'Filter by status')
    .option('-l, --limit <n>', 'Number of jobs to show', '10')
    .action(async (options: ListOptions) => {
      try {
        await listJobs(options);
      } catch (error) {
        output.error((error as Error).message);
        process.exit(1);
      }
    });

  // Get job status
  importerCmd
    .command('status')
    .description('Get detailed status of an import job')
    .argument('<jobId>', 'Job ID')
    .action(async (jobId: string, options: StatusOptions) => {
      try {
        await getJobStatus(jobId, options);
      } catch (error) {
        output.error((error as Error).message);
        process.exit(1);
      }
    });

  // Stream logs
  importerCmd
    .command('logs')
    .description('Stream job logs in real-time')
    .argument('<jobId>', 'Job ID')
    .option('-f, --follow', 'Keep following after completion')
    .action(async (jobId: string, options: LogsOptions) => {
      try {
        await streamLogs(jobId, options);
      } catch (error) {
        output.error((error as Error).message);
        process.exit(1);
      }
    });

  // Retry job
  importerCmd
    .command('retry')
    .description('Retry a failed or cancelled import job')
    .argument('<jobId>', 'Job ID')
    .option('-f, --follow', 'Follow the new job progress')
    .action(async (jobId: string, options: RetryOptions) => {
      try {
        await retryJob(jobId, options);
      } catch (error) {
        output.error((error as Error).message);
        process.exit(1);
      }
    });

  // Cancel job
  importerCmd
    .command('cancel')
    .description('Cancel a running import job')
    .argument('<jobId>', 'Job ID')
    .action(async (jobId: string, options: CancelOptions) => {
      try {
        await cancelJob(jobId, options);
      } catch (error) {
        output.error((error as Error).message);
        process.exit(1);
      }
    });
}

// Export functions for interactive mode
export {
  listHandlers,
  startImport,
  listJobs,
  getJobStatus,
  streamLogs,
  retryJob,
  cancelJob,
};
