import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ImportHandler, ImportHandlerInfo } from './import-handler.interface';

/**
 * Registry for import handlers
 * Handlers register themselves here during module initialization
 */
@Injectable()
export class ImportHandlerRegistry implements OnModuleInit {
  private readonly logger = new Logger(ImportHandlerRegistry.name);
  private readonly handlers = new Map<string, ImportHandler>();

  onModuleInit() {
    this.logger.log(`Import handler registry initialized with ${this.handlers.size} handlers`);
  }

  /**
   * Register a handler
   */
  register(handler: ImportHandler): void {
    if (this.handlers.has(handler.type)) {
      throw new Error(`Handler with type '${handler.type}' is already registered`);
    }
    this.handlers.set(handler.type, handler);
    this.logger.log(`Registered import handler: ${handler.type} (${handler.name})`);
  }

  /**
   * Get a handler by type
   */
  get(type: string): ImportHandler | undefined {
    return this.handlers.get(type);
  }

  /**
   * Get a handler by type, throwing if not found
   */
  getOrThrow(type: string): ImportHandler {
    const handler = this.handlers.get(type);
    if (!handler) {
      throw new Error(`Import handler '${type}' not found`);
    }
    return handler;
  }

  /**
   * Check if a handler exists
   */
  has(type: string): boolean {
    return this.handlers.has(type);
  }

  /**
   * List all registered handlers
   */
  list(): ImportHandler[] {
    return Array.from(this.handlers.values());
  }

  /**
   * List handler info for API responses
   */
  listInfo(): ImportHandlerInfo[] {
    return this.list().map(h => h.getInfo());
  }

  /**
   * List only enabled handlers
   */
  listEnabled(): ImportHandler[] {
    return this.list().filter(h => h.enabled);
  }
}
