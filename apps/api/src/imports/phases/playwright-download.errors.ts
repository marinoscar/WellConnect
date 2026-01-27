/**
 * Base error class for Playwright download phase errors.
 * All specialized errors extend this class.
 */
export class PlaywrightDownloadError extends Error {
  constructor(
    message: string,
    public readonly phase: string,
    public readonly context: Record<string, unknown>
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Error thrown when browser launch fails.
 */
export class BrowserLaunchError extends PlaywrightDownloadError {
  constructor(originalError: Error, context: Record<string, unknown> = {}) {
    super(
      `Failed to launch browser: ${originalError.message}`,
      'download',
      { originalError: originalError.message, ...context }
    );
  }
}

/**
 * Error thrown when page navigation fails.
 */
export class NavigationError extends PlaywrightDownloadError {
  constructor(url: string, originalError: Error, context: Record<string, unknown> = {}) {
    super(
      `Failed to navigate to ${url}: ${originalError.message}`,
      'download',
      { url, originalError: originalError.message, ...context }
    );
  }
}

/**
 * Error thrown when selector wait times out.
 */
export class SelectorTimeoutError extends PlaywrightDownloadError {
  constructor(
    selector: string,
    url: string,
    timeout: number,
    context: Record<string, unknown> = {}
  ) {
    super(
      `Selector "${selector}" not found on ${url} within ${timeout}ms`,
      'download',
      { selector, url, timeout, ...context }
    );
  }
}

/**
 * Error thrown when download event times out.
 */
export class DownloadTimeoutError extends PlaywrightDownloadError {
  constructor(timeout: number, context: Record<string, unknown> = {}) {
    super(
      `Download did not start within ${timeout}ms`,
      'download',
      { timeout, ...context }
    );
  }
}

/**
 * Error thrown when download stream creation or piping fails.
 */
export class DownloadStreamError extends PlaywrightDownloadError {
  constructor(originalError: Error, context: Record<string, unknown> = {}) {
    super(
      `Failed to stream download: ${originalError.message}`,
      'download',
      { originalError: originalError.message, ...context }
    );
  }
}

/**
 * Error thrown when file system operations fail.
 */
export class FileSystemError extends PlaywrightDownloadError {
  constructor(operation: string, path: string, originalError: Error, context: Record<string, unknown> = {}) {
    super(
      `File system operation "${operation}" failed for ${path}: ${originalError.message}`,
      'download',
      { operation, path, originalError: originalError.message, ...context }
    );
  }
}
