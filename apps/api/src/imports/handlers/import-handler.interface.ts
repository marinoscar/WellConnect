import { z } from 'zod';
import { ImportPhase } from './import-phase.interface';

/**
 * Handler metadata for UI display
 */
export interface ImportHandlerInfo {
  type: string;
  name: string;
  description: string;
  enabled: boolean;
}

/**
 * Interface for import handlers (e.g., Texas RRC PDQ, Oklahoma OCC)
 * Each data source implements its own handler
 */
export interface ImportHandler {
  /** Unique identifier (e.g., 'texas-rrc-pdq', 'oklahoma-occ') */
  readonly type: string;

  /** Human-readable name for UI display */
  readonly name: string;

  /** Description shown in UI when selecting import type */
  readonly description: string;

  /** Whether this handler is currently enabled */
  readonly enabled: boolean;

  /** Zod schema for handler-specific configuration */
  readonly configSchema: z.ZodSchema;

  /** Phases this handler executes (in order) */
  readonly phases: ImportPhase[];

  /** Get default configuration values */
  getDefaultConfig(): Record<string, unknown>;

  /** Validate that prerequisites are met (e.g., DB tables exist) */
  validatePrerequisites(): Promise<void>;

  /** Get handler info for API responses */
  getInfo(): ImportHandlerInfo;
}
