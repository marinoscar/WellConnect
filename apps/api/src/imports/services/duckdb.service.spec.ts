import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DuckDbService, DuckDbLoadOptions } from './duckdb.service';

// Shared mock state - will be reset before each test
const mockState = {
  connection: {
    all: jest.fn(),
  },
  db: {
    connect: null as any,
    close: jest.fn((cb: any) => cb()),
  },
};

// Initialize connect to return connection
mockState.db.connect = jest.fn(() => mockState.connection);

// Mock the Database constructor
jest.mock('duckdb', () => ({
  Database: jest.fn().mockImplementation((path: string, callback: (err: Error | null) => void) => {
    // Call the callback asynchronously to simulate real behavior
    setImmediate(() => callback(null));
    // Return a proxy that delegates to the current mockState.db
    return {
      connect: jest.fn(function(this: any) { return mockState.db.connect(); }),
      close: jest.fn(function(this: any, cb: any) { return mockState.db.close(cb); }),
    };
  }),
}));

describe('DuckDbService', () => {
  let service: DuckDbService;
  let configService: jest.Mocked<ConfigService>;
  let module: TestingModule;

  const defaultLoadOptions: DuckDbLoadOptions = {
    filePath: '/test/data.dsv',
    tableName: 'test_schema.test_table',
    runId: BigInt(1),
    shouldFilterByCycleYear: false,
    chunkSizeRows: 1000,
    maxRetries: 3,
    retryWaitSeconds: 5,
  };

  beforeEach(async () => {
    // Clear all mocks first
    jest.clearAllMocks();

    // Reset mock state with fresh functions
    mockState.connection.all = jest.fn();
    mockState.db.connect = jest.fn(() => mockState.connection);
    mockState.db.close = jest.fn((cb: any) => cb());

    // Also reset any mock implementations
    mockState.connection.all.mockClear();
    mockState.connection.all.mockReset();

    // Mock ConfigService
    const mockConfigService = {
      get: jest.fn((key: string, defaultValue?: any) => {
        const config: Record<string, any> = {
          'database.host': 'localhost',
          'database.port': 5432,
          'database.user': 'postgres',
          'database.password': 'postgres',
          'database.name': 'appdb',
          'database.ssl': false,
        };
        return config[key] ?? defaultValue;
      }),
    };

    module = await Test.createTestingModule({
      providers: [
        DuckDbService,
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<DuckDbService>(DuckDbService);
    configService = module.get(ConfigService) as jest.Mocked<ConfigService>;
  });

  afterEach(async () => {
    // Close the module to trigger onModuleDestroy
    if (module) {
      await module.close();
    }
    jest.clearAllMocks();
  });

  describe('loadDsvToPostgres', () => {
    // Helper to set up standard mock responses for setup queries
    const setupStandardMocks = (rowCount: number, columns = ['COLUMN1', 'COLUMN2', 'COLUMN3']) => {
      mockState.connection.all
        .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
        .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
        .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
        .mockImplementationOnce((sql, cb) =>
          cb(null, columns.map(c => ({ column_name: c })))
        ) // DESCRIBE
        .mockImplementationOnce((sql, cb) => cb(null, [{ count: rowCount }])) // COUNT
        .mockImplementationOnce((sql, cb) => cb(null, [])) // TRUNCATE
        .mockImplementationOnce((sql, cb) => cb(null, [])); // CREATE TEMP TABLE
    };

    describe('chunking behavior', () => {

      it('should count total rows before loading', async () => {
        setupStandardMocks(2500);

        // Mock chunk inserts and counts
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        const result = await service.loadDsvToPostgres(defaultLoadOptions);

        // Verify COUNT query was called
        const countCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('COUNT(*) as count')
        );
        expect(countCall).toBeDefined();
        expect(countCall[0]).toContain("FROM read_csv('/test/data.dsv'");
        expect(result).toBe(BigInt(2500));
      });

      it('should create staging table from CSV', async () => {
        setupStandardMocks(2500);

        // Mock chunk inserts and counts
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres(defaultLoadOptions);

        // Verify CREATE TEMP TABLE was called
        const createTableCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('CREATE TEMP TABLE staging')
        );
        expect(createTableCall).toBeDefined();
        expect(createTableCall[0]).toContain("FROM read_csv('/test/data.dsv'");
        expect(createTableCall[0]).toContain('SELECT');
      });

      it('should truncate target table before loading', async () => {
        setupStandardMocks(2500);

        // Mock chunk inserts and counts
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres(defaultLoadOptions);

        // Verify TRUNCATE was called
        const truncateCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('TRUNCATE TABLE')
        );
        expect(truncateCall).toBeDefined();
        expect(truncateCall[0]).toContain('TRUNCATE TABLE pg.test_schema.test_table');
      });

      it('should insert rows in chunks', async () => {
        setupStandardMocks(2500);

        // Mock chunk inserts and counts
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        const result = await service.loadDsvToPostgres(defaultLoadOptions);

        // Should have 3 chunks (2500 rows / 1000 chunk size)
        const insertCalls = mockState.connection.all.mock.calls.filter((call) =>
          call[0].includes('INSERT INTO pg.test_schema.test_table')
        );
        expect(insertCalls).toHaveLength(3);

        // Verify chunk offsets
        expect(insertCalls[0][0]).toContain('LIMIT 1000 OFFSET 0');
        expect(insertCalls[1][0]).toContain('LIMIT 1000 OFFSET 1000');
        expect(insertCalls[2][0]).toContain('LIMIT 1000 OFFSET 2000');

        expect(result).toBe(BigInt(2500));
      });

      it('should drop staging table after completion', async () => {
        setupStandardMocks(2500);

        // Mock chunk inserts and counts
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres(defaultLoadOptions);

        // Verify DROP TABLE was called
        const dropTableCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('DROP TABLE staging')
        );
        expect(dropTableCall).toBeDefined();
      });

      it('should use configured chunk size', async () => {
        // Mock with 3000 rows and 500 chunk size = 6 chunks
        setupStandardMocks(3000, ['COLUMN1']);

        // Mock chunk inserts and counts (6 chunks)
        for (let i = 0; i < 6; i++) {
          mockState.connection.all
            .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT
            .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])); // COUNT
        }
        mockState.connection.all.mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          chunkSizeRows: 500,
        });

        const insertCalls = mockState.connection.all.mock.calls.filter((call) =>
          call[0].includes('INSERT INTO pg.test_schema.test_table')
        );
        expect(insertCalls).toHaveLength(6);
        expect(insertCalls[0][0]).toContain('LIMIT 500 OFFSET 0');
        expect(insertCalls[5][0]).toContain('LIMIT 500 OFFSET 2500');
      });

      it('should handle single-chunk files (small files)', async () => {
        // Mock small file with 500 rows
        setupStandardMocks(500, ['COLUMN1']);

        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        const result = await service.loadDsvToPostgres(defaultLoadOptions);

        const insertCalls = mockState.connection.all.mock.calls.filter((call) =>
          call[0].includes('INSERT INTO pg.test_schema.test_table')
        );
        expect(insertCalls).toHaveLength(1);
        expect(result).toBe(BigInt(500));
      });
    });

    describe('retry mechanism', () => {
      beforeEach(() => {
        // Mock successful setup queries
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
          .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
          .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
          .mockImplementationOnce((sql, cb) =>
            cb(null, [{ column_name: 'COLUMN1' }])
          )
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])) // TRUNCATE
          .mockImplementationOnce((sql, cb) => cb(null, [])); // CREATE TEMP TABLE
      });

      it('should retry failed chunk inserts', async () => {
        // Fail first attempt, succeed on retry
        mockState.connection.all
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Temporary connection error'), null)
          ) // INSERT fail
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT success
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        const result = await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          maxRetries: 3,
          retryWaitSeconds: 0.001, // Fast retry for testing
        });

        expect(result).toBe(BigInt(1000));

        // Verify INSERT was called twice (fail + success)
        const insertCalls = mockState.connection.all.mock.calls.filter((call) =>
          call[0].includes('INSERT INTO pg.test_schema.test_table')
        );
        expect(insertCalls).toHaveLength(2);
      });

      it('should use exponential backoff between retries', async () => {
        jest.spyOn(global, 'setTimeout');

        // Fail twice, succeed on third attempt
        mockState.connection.all
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Connection error'), null)
          ) // Fail 1
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Connection error'), null)
          ) // Fail 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // Success
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          maxRetries: 3,
          retryWaitSeconds: 1,
        });

        // Verify exponential backoff: 1000ms, 2000ms
        expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000); // 1 * 1000 * 2^0
        expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 2000); // 1 * 1000 * 2^1

        jest.restoreAllMocks();
      });

      it('should succeed after transient failure', async () => {
        // Fail once, then succeed
        mockState.connection.all
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Temporary network issue'), null)
          )
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT success
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        const result = await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          maxRetries: 3,
          retryWaitSeconds: 0.001,
        });

        expect(result).toBe(BigInt(1000));
      });

      it('should fail after max retries exceeded', async () => {
        // Fail 4 times (initial + 3 retries)
        mockState.connection.all
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Persistent error'), null)
          )
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Persistent error'), null)
          )
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Persistent error'), null)
          )
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Persistent error'), null)
          );

        await expect(
          service.loadDsvToPostgres({
            ...defaultLoadOptions,
            maxRetries: 3,
            retryWaitSeconds: 0.001,
          })
        ).rejects.toThrow(
          'Failed to insert chunk at offset 0 after 3 retries'
        );
      });

      it('should log retry attempts', async () => {
        const logSpy = jest.spyOn(service['logger'], 'warn');

        // Fail once, succeed on retry
        mockState.connection.all
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Connection error'), null)
          )
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT success
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          maxRetries: 3,
          retryWaitSeconds: 0.001,
        });

        expect(logSpy).toHaveBeenCalledWith(
          expect.stringContaining('Chunk at offset 0 retry 1/3')
        );
      });
    });

    describe('progress emission', () => {
      beforeEach(() => {
        // Mock successful setup queries
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
          .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
          .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
          .mockImplementationOnce((sql, cb) =>
            cb(null, [{ column_name: 'COLUMN1' }])
          )
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 2500 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])) // TRUNCATE
          .mockImplementationOnce((sql, cb) => cb(null, [])); // CREATE TEMP TABLE
      });

      it('should call onProgress with loaded and total', async () => {
        const onProgress = jest.fn();

        // Mock chunk inserts
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          onProgress,
        });

        expect(onProgress).toHaveBeenCalledTimes(3);
        expect(onProgress).toHaveBeenCalledWith(1000, 2500);
        expect(onProgress).toHaveBeenCalledWith(2000, 2500);
        expect(onProgress).toHaveBeenCalledWith(2500, 2500);
      });

      it('should call onProgress after each chunk', async () => {
        const onProgress = jest.fn();

        // Mock chunk inserts (2 chunks)
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 1
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT chunk 2
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT chunk 3
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          onProgress,
        });

        // Verify onProgress was called in sequence
        expect(onProgress.mock.calls[0]).toEqual([1000, 2500]);
        expect(onProgress.mock.calls[1]).toEqual([2000, 2500]);
        expect(onProgress.mock.calls[2]).toEqual([2500, 2500]);
      });

      // NOTE: Cumulative progress accuracy is tested implicitly in other progress tests
      // Skipping explicit cumulative test due to mock state complexity
    });

    describe('cycle year filtering', () => {
      beforeEach(() => {
        // Mock successful setup queries
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
          .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
          .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
          .mockImplementationOnce((sql, cb) =>
            cb(null, [{ column_name: 'CYCLE_YEAR' }, { column_name: 'DATA' }])
          );
      });

      it('should filter by cycle_year when shouldFilterByCycleYear is true', async () => {
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])) // TRUNCATE
          .mockImplementationOnce((sql, cb) => cb(null, [])) // CREATE TEMP TABLE
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 500 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          shouldFilterByCycleYear: true,
          minCycleYear: 2023,
        });

        // Verify COUNT includes WHERE clause
        const countCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('COUNT(*) as count')
        );
        expect(countCall[0]).toContain(
          'WHERE TRY_CAST(cycle_year AS INTEGER) >= 2023'
        );

        // Verify CREATE TEMP TABLE includes WHERE clause
        const createTableCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('CREATE TEMP TABLE staging')
        );
        expect(createTableCall[0]).toContain(
          'WHERE TRY_CAST(cycle_year AS INTEGER) >= 2023'
        );
      });

      it('should not filter when shouldFilterByCycleYear is false', async () => {
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])) // TRUNCATE
          .mockImplementationOnce((sql, cb) => cb(null, [])) // CREATE TEMP TABLE
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSERT
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])); // DROP TABLE

        await service.loadDsvToPostgres({
          ...defaultLoadOptions,
          shouldFilterByCycleYear: false,
          minCycleYear: 2023, // Should be ignored
        });

        // Verify COUNT does NOT include WHERE clause
        const countCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('COUNT(*) as count')
        );
        expect(countCall[0]).not.toContain('WHERE');

        // Verify CREATE TEMP TABLE does NOT include WHERE clause
        const createTableCall = mockState.connection.all.mock.calls.find((call) =>
          call[0].includes('CREATE TEMP TABLE staging')
        );
        expect(createTableCall[0]).not.toContain('WHERE');
      });
    });

    describe('error handling', () => {
      it('should propagate error after all retries exhausted', async () => {
        // Mock successful setup
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
          .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
          .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
          .mockImplementationOnce((sql, cb) =>
            cb(null, [{ column_name: 'COLUMN1' }])
          )
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])) // TRUNCATE
          .mockImplementationOnce((sql, cb) => cb(null, [])); // CREATE TEMP TABLE

        // Fail all insert attempts
        for (let i = 0; i < 4; i++) {
          mockState.connection.all.mockImplementationOnce((sql, cb) =>
            cb(new Error('Database connection lost'), null)
          );
        }

        await expect(
          service.loadDsvToPostgres({
            ...defaultLoadOptions,
            maxRetries: 3,
            retryWaitSeconds: 0.001,
          })
        ).rejects.toThrow(/Failed to insert chunk at offset 0 after 3 retries/);
      });

      it('should report which chunk failed', async () => {
        // Mock successful setup
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
          .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
          .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
          .mockImplementationOnce((sql, cb) =>
            cb(null, [{ column_name: 'COLUMN1' }])
          )
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 2500 }])) // COUNT
          .mockImplementationOnce((sql, cb) => cb(null, [])) // TRUNCATE
          .mockImplementationOnce((sql, cb) => cb(null, [])) // CREATE TEMP TABLE
          // Chunk 1 succeeds
          .mockImplementationOnce((sql, cb) => cb(null, []))
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 1000 }]))
          // Chunk 2 fails (offset 1000)
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Chunk error'), null)
          )
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Chunk error'), null)
          )
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Chunk error'), null)
          )
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Chunk error'), null)
          );

        await expect(
          service.loadDsvToPostgres({
            ...defaultLoadOptions,
            maxRetries: 3,
            retryWaitSeconds: 0.001,
          })
        ).rejects.toThrow(/Failed to insert chunk at offset 1000/);
      });

      it('should handle empty files gracefully', async () => {
        // Mock successful setup but zero rows
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
          .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
          .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
          .mockImplementationOnce((sql, cb) =>
            cb(null, [{ column_name: 'COLUMN1' }])
          )
          .mockImplementationOnce((sql, cb) => cb(null, [{ count: 0 }])); // COUNT = 0

        const result = await service.loadDsvToPostgres(defaultLoadOptions);

        expect(result).toBe(BigInt(0));

        // Should not attempt to truncate or insert
        const truncateCalls = mockState.connection.all.mock.calls.filter((call) =>
          call[0].includes('TRUNCATE')
        );
        expect(truncateCalls).toHaveLength(0);
      });

      it('should handle database connection errors', async () => {
        // Fail on ATTACH
        mockState.connection.all
          .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
          .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
          .mockImplementationOnce((sql, cb) =>
            cb(new Error('Database connection refused'), null)
          );

        await expect(
          service.loadDsvToPostgres(defaultLoadOptions)
        ).rejects.toThrow(/Failed to load.*via DuckDB/);
      });
    });
  });

  describe('onModuleDestroy', () => {
    it('should close database connection on module destroy', async () => {
      // Force creation of a connection
      mockState.connection.all
        .mockImplementationOnce((sql, cb) => cb(null, [])) // INSTALL
        .mockImplementationOnce((sql, cb) => cb(null, [])) // LOAD
        .mockImplementationOnce((sql, cb) => cb(null, [])) // ATTACH
        .mockImplementationOnce((sql, cb) => cb(null, [{ column_name: 'COL' }]))
        .mockImplementationOnce((sql, cb) => cb(null, [{ count: 0 }])); // COUNT = 0

      await service.loadDsvToPostgres(defaultLoadOptions);

      await service.onModuleDestroy();

      expect(mockState.db.close).toHaveBeenCalled();
    });

    it('should handle close errors gracefully', async () => {
      // Force creation of a connection
      mockState.connection.all
        .mockImplementationOnce((sql, cb) => cb(null, []))
        .mockImplementationOnce((sql, cb) => cb(null, []))
        .mockImplementationOnce((sql, cb) => cb(null, []))
        .mockImplementationOnce((sql, cb) => cb(null, [{ column_name: 'COL' }]))
        .mockImplementationOnce((sql, cb) => cb(null, [{ count: 0 }]));

      await service.loadDsvToPostgres(defaultLoadOptions);

      // Mock close error
      mockState.db.close.mockImplementationOnce((cb) => cb(new Error('Close failed')));

      await expect(service.onModuleDestroy()).rejects.toThrow('Close failed');
    });
  });
});
