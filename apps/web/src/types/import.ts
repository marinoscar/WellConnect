export type ImportJobStatus =
  | 'pending'
  | 'downloading'
  | 'extracting'
  | 'loading'
  | 'cleanup'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface ImportJob {
  id: string;
  handlerType: string;
  status: ImportJobStatus;
  currentPhase?: string;
  currentFile?: string;
  totalFiles: number;
  processedFiles: number;
  totalRows: string;
  processedRows: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  downloadPath?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  createdById: string;
  runId?: string;
  createdBy?: {
    id: string;
    email: string;
    name?: string;
  };
}

export interface ImportHandler {
  type: string;
  name: string;
  description: string;
  enabled: boolean;
}

export interface ImportHandlerDetail extends ImportHandler {
  configSchema?: Record<string, unknown>;
  defaultConfig?: Record<string, unknown>;
  phases: string[];
}

export interface ListJobsResponse {
  jobs: ImportJob[];
  total: number;
  page: number;
  limit: number;
}

export interface ListHandlersResponse {
  handlers: ImportHandler[];
}
