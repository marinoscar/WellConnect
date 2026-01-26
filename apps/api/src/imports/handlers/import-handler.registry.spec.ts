import { Test, TestingModule } from '@nestjs/testing';
import { ImportHandlerRegistry } from './import-handler.registry';
import { ImportHandler, ImportHandlerInfo } from './import-handler.interface';
import { z } from 'zod';

describe('ImportHandlerRegistry', () => {
  let registry: ImportHandlerRegistry;

  const createMockHandler = (type: string, enabled = true): ImportHandler => ({
    type,
    name: `${type} Handler`,
    description: `Description for ${type}`,
    enabled,
    configSchema: z.object({}),
    phases: [],
    getDefaultConfig: () => ({}),
    validatePrerequisites: jest.fn().mockResolvedValue(undefined),
    getInfo: (): ImportHandlerInfo => ({
      type,
      name: `${type} Handler`,
      description: `Description for ${type}`,
      enabled,
    }),
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ImportHandlerRegistry],
    }).compile();

    registry = module.get<ImportHandlerRegistry>(ImportHandlerRegistry);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('register', () => {
    it('should register a handler successfully', () => {
      const handler = createMockHandler('test-handler');

      expect(() => registry.register(handler)).not.toThrow();
      expect(registry.has('test-handler')).toBe(true);
    });

    it('should throw error when registering duplicate handler type', () => {
      const handler1 = createMockHandler('duplicate-handler');
      const handler2 = createMockHandler('duplicate-handler');

      registry.register(handler1);

      expect(() => registry.register(handler2)).toThrow(
        "Handler with type 'duplicate-handler' is already registered"
      );
    });

    it('should register multiple different handlers', () => {
      const handler1 = createMockHandler('handler-1');
      const handler2 = createMockHandler('handler-2');
      const handler3 = createMockHandler('handler-3');

      registry.register(handler1);
      registry.register(handler2);
      registry.register(handler3);

      expect(registry.list()).toHaveLength(3);
    });
  });

  describe('get', () => {
    it('should return handler when it exists', () => {
      const handler = createMockHandler('existing-handler');
      registry.register(handler);

      const result = registry.get('existing-handler');

      expect(result).toBeDefined();
      expect(result?.type).toBe('existing-handler');
    });

    it('should return undefined when handler does not exist', () => {
      const result = registry.get('non-existent-handler');

      expect(result).toBeUndefined();
    });
  });

  describe('getOrThrow', () => {
    it('should return handler when it exists', () => {
      const handler = createMockHandler('existing-handler');
      registry.register(handler);

      const result = registry.getOrThrow('existing-handler');

      expect(result).toBeDefined();
      expect(result.type).toBe('existing-handler');
    });

    it('should throw error when handler does not exist', () => {
      expect(() => registry.getOrThrow('non-existent-handler')).toThrow(
        "Import handler 'non-existent-handler' not found"
      );
    });
  });

  describe('has', () => {
    it('should return true when handler exists', () => {
      const handler = createMockHandler('test-handler');
      registry.register(handler);

      expect(registry.has('test-handler')).toBe(true);
    });

    it('should return false when handler does not exist', () => {
      expect(registry.has('non-existent-handler')).toBe(false);
    });
  });

  describe('list', () => {
    it('should return empty array when no handlers registered', () => {
      const result = registry.list();

      expect(result).toEqual([]);
      expect(result).toHaveLength(0);
    });

    it('should return all registered handlers', () => {
      const handler1 = createMockHandler('handler-1');
      const handler2 = createMockHandler('handler-2');
      const handler3 = createMockHandler('handler-3');

      registry.register(handler1);
      registry.register(handler2);
      registry.register(handler3);

      const result = registry.list();

      expect(result).toHaveLength(3);
      expect(result).toContainEqual(handler1);
      expect(result).toContainEqual(handler2);
      expect(result).toContainEqual(handler3);
    });

    it('should include both enabled and disabled handlers', () => {
      const enabledHandler = createMockHandler('enabled-handler', true);
      const disabledHandler = createMockHandler('disabled-handler', false);

      registry.register(enabledHandler);
      registry.register(disabledHandler);

      const result = registry.list();

      expect(result).toHaveLength(2);
    });
  });

  describe('listInfo', () => {
    it('should return handler info for all registered handlers', () => {
      const handler1 = createMockHandler('handler-1');
      const handler2 = createMockHandler('handler-2');

      registry.register(handler1);
      registry.register(handler2);

      const result = registry.listInfo();

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        type: 'handler-1',
        name: 'handler-1 Handler',
        description: 'Description for handler-1',
        enabled: true,
      });
      expect(result[1]).toEqual({
        type: 'handler-2',
        name: 'handler-2 Handler',
        description: 'Description for handler-2',
        enabled: true,
      });
    });

    it('should return empty array when no handlers registered', () => {
      const result = registry.listInfo();

      expect(result).toEqual([]);
    });
  });

  describe('listEnabled', () => {
    it('should return only enabled handlers', () => {
      const enabledHandler1 = createMockHandler('enabled-1', true);
      const enabledHandler2 = createMockHandler('enabled-2', true);
      const disabledHandler = createMockHandler('disabled-1', false);

      registry.register(enabledHandler1);
      registry.register(enabledHandler2);
      registry.register(disabledHandler);

      const result = registry.listEnabled();

      expect(result).toHaveLength(2);
      expect(result).toContainEqual(enabledHandler1);
      expect(result).toContainEqual(enabledHandler2);
      expect(result).not.toContainEqual(disabledHandler);
    });

    it('should return empty array when all handlers are disabled', () => {
      const disabledHandler1 = createMockHandler('disabled-1', false);
      const disabledHandler2 = createMockHandler('disabled-2', false);

      registry.register(disabledHandler1);
      registry.register(disabledHandler2);

      const result = registry.listEnabled();

      expect(result).toEqual([]);
    });

    it('should return empty array when no handlers registered', () => {
      const result = registry.listEnabled();

      expect(result).toEqual([]);
    });
  });

  describe('onModuleInit', () => {
    it('should log initialization without errors', () => {
      const logSpy = jest.spyOn((registry as any).logger, 'log');

      registry.onModuleInit();

      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Import handler registry initialized')
      );
    });
  });
});
