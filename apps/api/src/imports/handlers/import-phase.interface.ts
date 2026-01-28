import { ImportJob } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';

/**
 * Context passed to each phase during execution
 */
export interface ImportPhaseContext {
  job: ImportJob;
  emitter: EventEmitter2;
  workDir: string;  // Temporary working directory for this job
  config: Record<string, unknown>;  // Handler-specific configuration
}

/**
 * Result returned from phase execution
 */
export interface ImportPhaseResult {
  success: boolean;
  message?: string;
  data?: Record<string, unknown>;  // Data to pass to next phase
}

/**
 * Interface for import phases (download, extract, load, cleanup)
 * Phases are reusable across handlers
 */
export interface ImportPhase {
  /** Unique name for this phase (e.g., 'download', 'extract', 'load') */
  readonly name: string;

  /** Human-readable description */
  readonly description: string;

  /**
   * Execute the phase
   * @param context Phase execution context
   * @param previousResult Result from previous phase (undefined for first phase)
   */
  execute(context: ImportPhaseContext, previousResult?: ImportPhaseResult): Promise<ImportPhaseResult>;

  /**
   * Optional rollback logic if phase fails
   */
  rollback?(context: ImportPhaseContext): Promise<void>;
}

/**
 * Checkpoint data for a single completed phase
 */
export interface ImportPhaseCheckpointEntry {
  completedAt: string;  // ISO 8601 timestamp
  data: Record<string, unknown>;  // The phase's result.data
}

/**
 * File state for checkpoint validation
 * Used to verify files still exist before resuming
 */
export interface ImportCheckpointFileState {
  downloadPath?: string;
  downloadFileSize?: number;
  extractDir?: string;
  extractedFiles?: string[];
  extractedFilesCount?: number;
}

/**
 * Checkpoint stored in metadata for job resume functionality
 * Allows retrying a failed job from the last completed phase
 */
export interface ImportJobCheckpoint {
  /** The index of the last successfully completed phase (0-based) */
  lastCompletedPhaseIndex: number;

  /** Name of the last completed phase for human readability */
  lastCompletedPhaseName: string;

  /** Timestamp when the checkpoint was created */
  checkpointedAt: string;  // ISO 8601

  /** Phase results keyed by phase name */
  phaseResults: Record<string, ImportPhaseCheckpointEntry>;

  /** File integrity verification data */
  fileState?: ImportCheckpointFileState;
}
