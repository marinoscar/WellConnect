import inquirer from 'inquirer';
import { loadTokens } from '../lib/auth-store.js';
import {
  listHandlers,
  startImport,
  listJobs,
  getJobStatus,
  streamLogs,
  retryJob,
  cancelJob,
} from '../commands/importer.js';
import * as output from '../utils/output.js';
import { getIcon } from '../utils/config.js';
import { showAuthMenu } from './auth-menu.js';

/**
 * Prompt for handler type
 */
async function promptHandlerType(): Promise<string> {
  const { handler } = await inquirer.prompt([
    {
      type: 'input',
      name: 'handler',
      message: 'Enter handler type (e.g., texas-rrc-pdq):',
      validate: (input: string) => {
        if (!input.trim()) {
          return 'Handler type is required';
        }
        return true;
      },
    },
  ]);
  return handler.trim();
}

/**
 * Prompt for job ID
 */
async function promptJobId(): Promise<string> {
  const { jobId } = await inquirer.prompt([
    {
      type: 'input',
      name: 'jobId',
      message: 'Enter job ID:',
      validate: (input: string) => {
        if (!input.trim()) {
          return 'Job ID is required';
        }
        return true;
      },
    },
  ]);
  return jobId.trim();
}

/**
 * Show the importer menu
 */
export async function showImporterMenu(): Promise<void> {
  // Check if authenticated
  const tokens = loadTokens();
  if (!tokens) {
    output.blank();
    output.warn('Not authenticated.');
    output.info('Please login first: app auth login');
    output.blank();

    await inquirer.prompt([
      {
        type: 'input',
        name: 'continue',
        message: 'Press Enter to continue...',
      },
    ]);
    return;
  }

  while (true) {
    output.blank();

    const { action } = await inquirer.prompt([
      {
        type: 'list',
        name: 'action',
        message: 'Data Importer:',
        choices: [
          {
            name: `${getIcon('📋', '>')} List available handlers`,
            value: 'handlers',
          },
          {
            name: `${getIcon('▶️', '>')} Start new import`,
            value: 'start',
          },
          {
            name: `${getIcon('📊', '>')} List import jobs`,
            value: 'list',
          },
          {
            name: `${getIcon('🔍', '>')} Get job status`,
            value: 'status',
          },
          {
            name: `${getIcon('📜', '>')} Stream job logs`,
            value: 'logs',
          },
          {
            name: `${getIcon('🔄', '>')} Retry failed job`,
            value: 'retry',
          },
          {
            name: `${getIcon('⏹️', '>')} Cancel running job`,
            value: 'cancel',
          },
          new inquirer.Separator(),
          {
            name: `${getIcon('←', '<')} Back`,
            value: 'back',
          },
        ],
      },
    ]);

    if (action === 'back') {
      return;
    }

    try {
      switch (action) {
        case 'handlers':
          await listHandlers();
          break;

        case 'start': {
          const handler = await promptHandlerType();
          const { followProgress } = await inquirer.prompt([
            {
              type: 'confirm',
              name: 'followProgress',
              message: 'Follow job progress after starting?',
              default: true,
            },
          ]);
          await startImport({ handler, follow: followProgress });
          break;
        }

        case 'list': {
          const { filter } = await inquirer.prompt([
            {
              type: 'list',
              name: 'filter',
              message: 'Filter jobs by:',
              choices: [
                { name: 'All jobs', value: 'all' },
                { name: 'By status', value: 'status' },
                { name: 'By handler type', value: 'handler' },
              ],
            },
          ]);

          let options: any = {};

          if (filter === 'status') {
            const { status } = await inquirer.prompt([
              {
                type: 'list',
                name: 'status',
                message: 'Select status:',
                choices: [
                  'pending',
                  'downloading',
                  'extracting',
                  'loading',
                  'cleanup',
                  'completed',
                  'failed',
                  'cancelled',
                ],
              },
            ]);
            options.status = status;
          } else if (filter === 'handler') {
            const handler = await promptHandlerType();
            options.handler = handler;
          }

          await listJobs(options);
          break;
        }

        case 'status': {
          const jobId = await promptJobId();
          await getJobStatus(jobId, {});
          break;
        }

        case 'logs': {
          const jobId = await promptJobId();
          const { keepFollowing } = await inquirer.prompt([
            {
              type: 'confirm',
              name: 'keepFollowing',
              message: 'Keep following after completion?',
              default: false,
            },
          ]);
          await streamLogs(jobId, { follow: keepFollowing });
          break;
        }

        case 'retry': {
          const jobId = await promptJobId();
          const { followProgress } = await inquirer.prompt([
            {
              type: 'confirm',
              name: 'followProgress',
              message: 'Follow job progress after retry?',
              default: true,
            },
          ]);
          await retryJob(jobId, { follow: followProgress });
          break;
        }

        case 'cancel': {
          const jobId = await promptJobId();
          const { confirm } = await inquirer.prompt([
            {
              type: 'confirm',
              name: 'confirm',
              message: 'Are you sure you want to cancel this job?',
              default: false,
            },
          ]);

          if (confirm) {
            await cancelJob(jobId, {});
          } else {
            output.info('Cancelled');
          }
          break;
        }
      }
    } catch (error) {
      const errorMsg = (error as Error).message;
      output.error(errorMsg);

      // Check if this is an authentication error and offer to login
      if (
        errorMsg.includes('Session expired') ||
        errorMsg.includes('Not authenticated') ||
        errorMsg.includes('login')
      ) {
        output.blank();
        const { loginNow } = await inquirer.prompt([
          {
            type: 'confirm',
            name: 'loginNow',
            message: 'Would you like to login now?',
            default: true,
          },
        ]);

        if (loginNow) {
          await showAuthMenu();
          continue; // Skip the "Press Enter" prompt and show importer menu again
        }
      }
    }

    // Wait for user to press enter before showing menu again
    await inquirer.prompt([
      {
        type: 'input',
        name: 'continue',
        message: 'Press Enter to continue...',
      },
    ]);
  }
}
