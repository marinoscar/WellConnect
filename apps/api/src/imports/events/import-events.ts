/**
 * Event types emitted during import processing
 */

export interface ImportProgressEvent {
  jobId: string;
  phase: string;
  progress: number;
  message: string;
  timestamp: string;
  file?: string;
  processedRows?: number;
  totalRows?: number;
}

export interface ImportPhaseStartEvent {
  jobId: string;
  phase: string;
}

export interface ImportPhaseCompleteEvent {
  jobId: string;
  phase: string;
  result: {
    success: boolean;
    message?: string;
    data?: Record<string, unknown>;
  };
}

export interface ImportCompleteEvent {
  jobId: string;
  status: 'completed' | 'failed' | 'cancelled';
  error?: string;
  message?: string;
  runId?: string;
  duration?: number;
}

export interface ImportFileProgressEvent {
  jobId: string;
  file: string;
  loaded: number;
  total: number;
}

// Event names as constants
export const IMPORT_EVENTS = {
  PROGRESS: 'import.progress',
  PHASE_START: 'import.phase.start',
  PHASE_COMPLETE: 'import.phase.complete',
  COMPLETE: 'import.complete',
  FILE_PROGRESS: 'import.file.progress',
} as const;
