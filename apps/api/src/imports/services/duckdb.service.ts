import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as duckdb from 'duckdb';
import * as path from 'path';

export interface DuckDbLoadOptions {
  filePath: string;
  tableName: string;
  runId: bigint;
  minCycleYear?: number;
  shouldFilterByCycleYear: boolean;
  onProgress?: (loaded: number, total: number) => void;
  chunkSizeRows?: number;     // Rows per chunk (default 1,000,000 for ~500MB)
  maxRetries?: number;        // Default 3
  retryWaitSeconds?: number;  // Default 5
  dateColumns?: string[];     // Column names that contain dates (uppercase)
  dateFormat?: string;        // DuckDB strptime format (default: '%d-%b-%y' for Oracle DD-MON-YY)
}

@Injectable()
export class DuckDbService implements OnModuleDestroy {
  private readonly logger = new Logger(DuckDbService.name);
  private db: duckdb.Database | null = null;

  constructor(private readonly configService: ConfigService) {}

  async onModuleDestroy() {
    if (this.db) {
      await this.closeConnection();
    }
  }

  /**
   * Load a DSV file into PostgreSQL using DuckDB with chunked inserts.
   * This method TRUNCATES the target table before loading (full refresh).
   * Files up to 12GB are handled without loading into memory.
   */
  async loadDsvToPostgres(options: DuckDbLoadOptions): Promise<bigint> {
    const {
      filePath,
      tableName,
      runId,
      minCycleYear,
      shouldFilterByCycleYear,
      onProgress,
      chunkSizeRows = 1_000_000,
      maxRetries = 3,
      retryWaitSeconds = 5,
      dateColumns = [],
      dateFormat = '%d-%b-%y', // Oracle DD-MON-YY format
    } = options;
    const fileName = path.basename(filePath);
    const dateColumnSet = new Set(dateColumns.map(c => c.toUpperCase()));

    this.logger.log(`Starting DuckDB load for ${fileName} -> ${tableName}`);

    let connection: duckdb.Connection | null = null;

    try {
      // Initialize DuckDB connection
      connection = await this.getConnection();

      // Install and load PostgreSQL extension (safe to call multiple times)
      await this.executeQuery(connection, 'INSTALL postgres;');
      await this.executeQuery(connection, 'LOAD postgres;');

      // Attach PostgreSQL database if not already attached
      // The connection is reused across multiple files, so pg may already exist
      await this.ensurePostgresAttached(connection);

      // Get column names from the DSV file header
      const columns = await this.getDsvColumns(connection, filePath);
      if (columns.length === 0) {
        throw new Error(`No columns found in ${fileName}`);
      }

      // Build WHERE clause for cycle year filtering
      const whereClause = shouldFilterByCycleYear && minCycleYear
        ? `WHERE TRY_CAST(cycle_year AS INTEGER) >= ${minCycleYear}`
        : '';

      // Count total rows (single file scan)
      this.logger.log(`Counting rows in ${fileName}...`);
      const totalRows = await this.countRows(connection, filePath, whereClause);
      this.logger.log(`Total rows to load: ${totalRows}`);

      if (totalRows === 0) {
        this.logger.log(`No rows to load from ${fileName}`);
        return BigInt(0);
      }

      // Calculate number of chunks (convert BigInt to Number for Math.ceil)
      const chunkCount = Math.ceil(Number(totalRows) / chunkSizeRows);
      this.logger.log(`Loading in ${chunkCount} chunk(s) of ${chunkSizeRows} rows each`);

      // Split schema and table name
      const [schema, table] = tableName.split('.');

      // Truncate the table before loading (full refresh)
      this.logger.log(`Truncating ${tableName} before load...`);
      const truncateSql = `TRUNCATE TABLE pg.${schema}.${table};`;
      await this.executeQuery(connection, truncateSql);

      // Create staging table from CSV (single file scan)
      this.logger.log(`Creating staging table from ${fileName}...`);
      await this.createStagingTable(connection, filePath, columns, whereClause);

      // Build column list (lowercase for PostgreSQL)
      const columnNames = columns.map(c => c.toLowerCase());

      // Build the SELECT clause with column aliasing (DSV uses UPPERCASE, Pg uses lowercase)
      // Date columns are transformed from Oracle DD-MON-YY format to DATE type
      const selectColumns = columns.map(col => {
        const colUpper = col.toUpperCase();
        if (dateColumnSet.has(colUpper)) {
          // Transform date: handle empty strings, NULL, and placeholder values like "00000000" or "000000"
          // TRY_STRPTIME returns NULL on parse failure (empty string, invalid format)
          return `CASE WHEN TRIM("${col}") = '' OR "${col}" IS NULL OR REGEXP_MATCHES("${col}", '^0+$') THEN NULL ELSE TRY_STRPTIME(UPPER("${col}"), '${dateFormat}')::DATE END AS ${col.toLowerCase()}`;
        }
        return `"${col}" AS ${col.toLowerCase()}`;
      }).join(', ');

      // Build the row_hash computation using MD5 of concatenated columns
      const hashExpression = `md5(concat_ws('|', ${columnNames.join(', ')}))`;

      // Build the column list for INSERT (run_id + columns + row_hash)
      const insertColumns = ['run_id', ...columnNames, 'row_hash'].join(', ');

      // Insert data in chunks
      let loadedSoFar = 0;
      for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex++) {
        const offset = chunkIndex * chunkSizeRows;
        const limit = chunkSizeRows;

        this.logger.debug(`Inserting chunk ${chunkIndex + 1}/${chunkCount} (offset=${offset}, limit=${limit})`);

        const rowsInserted = await this.insertChunkWithRetry(connection, {
          schema,
          table,
          insertColumns,
          selectColumns,
          hashExpression,
          runId,
          offset,
          limit,
          maxRetries,
          retryWaitSeconds,
        });

        loadedSoFar += rowsInserted;

        if (onProgress) {
          onProgress(loadedSoFar, totalRows);
        }

        this.logger.debug(`Chunk ${chunkIndex + 1}/${chunkCount} complete: ${rowsInserted} rows inserted (${loadedSoFar}/${totalRows} total)`);
      }

      // Drop staging table
      this.logger.debug(`Dropping staging table...`);
      await this.executeQuery(connection, 'DROP TABLE staging;');

      this.logger.log(`Loaded ${loadedSoFar} rows from ${fileName} using DuckDB`);

      return BigInt(loadedSoFar);
    } catch (error) {
      const err = error as Error;
      this.logger.error(`DuckDB load failed for ${fileName}: ${err.message}`, err.stack);
      throw new Error(`Failed to load ${fileName} via DuckDB: ${err.message}`);
    } finally {
      // Note: We don't close the connection here to allow reuse across multiple files
      // The connection will be closed when the module is destroyed
    }
  }

  /**
   * Get column names from a DSV file by reading the header
   */
  private async getDsvColumns(connection: duckdb.Connection, filePath: string): Promise<string[]> {
    try {
      const result = await this.executeQuery<Record<string, string>>(
        connection,
        `SELECT * FROM read_csv('${filePath.replace(/\\/g, '/')}',
          delim='}',
          header=true,
          ignore_errors=true,
          all_varchar=true
        ) LIMIT 0;`
      );

      // Extract column names from the result metadata
      // DuckDB returns an array, but we need to get column names from the first row's keys
      if (result.length === 0) {
        // Query the schema to get column names
        const schemaResult = await this.executeQuery<{ column_name: string }>(
          connection,
          `DESCRIBE SELECT * FROM read_csv('${filePath.replace(/\\/g, '/')}',
            delim='}',
            header=true,
            ignore_errors=true,
            all_varchar=true
          );`
        );
        return schemaResult.map(row => row.column_name);
      }

      return Object.keys(result[0]);
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Failed to read DSV columns: ${err.message}`);
      throw error;
    }
  }

  /**
   * Count total rows in DSV file after applying filter
   */
  private async countRows(
    connection: duckdb.Connection,
    filePath: string,
    whereClause: string
  ): Promise<number> {
    const countResult = await this.executeQuery<{ count: number }>(
      connection,
      `SELECT COUNT(*) as count
       FROM read_csv('${filePath.replace(/\\/g, '/')}',
         delim='}',
         header=true,
         ignore_errors=true,
         parallel=true,
         all_varchar=true
       )
       ${whereClause};`
    );

    // DuckDB returns BigInt for COUNT(*), convert to Number
    return Number(countResult[0]?.count) || 0;
  }

  /**
   * Create temporary staging table from CSV file
   */
  private async createStagingTable(
    connection: duckdb.Connection,
    filePath: string,
    columns: string[],
    whereClause: string
  ): Promise<void> {
    const selectColumns = columns.map(col => `"${col}"`).join(', ');

    const createTableSql = `
      CREATE TEMP TABLE staging AS
      SELECT ${selectColumns}
      FROM read_csv('${filePath.replace(/\\/g, '/')}',
        delim='}',
        header=true,
        ignore_errors=true,
        parallel=true,
        all_varchar=true
      )
      ${whereClause};
    `;

    await this.executeQuery(connection, createTableSql);
  }

  /**
   * Insert a chunk with retry logic
   */
  private async insertChunkWithRetry(
    connection: duckdb.Connection,
    options: {
      schema: string;
      table: string;
      insertColumns: string;
      selectColumns: string;
      hashExpression: string;
      runId: bigint;
      offset: number;
      limit: number;
      maxRetries: number;
      retryWaitSeconds: number;
    }
  ): Promise<number> {
    const {
      schema,
      table,
      insertColumns,
      selectColumns,
      hashExpression,
      runId,
      offset,
      limit,
      maxRetries,
      retryWaitSeconds,
    } = options;

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        const waitMs = retryWaitSeconds * 1000 * Math.pow(2, attempt - 1);
        this.logger.warn(
          `Chunk at offset ${offset} retry ${attempt}/${maxRetries} after ${waitMs}ms`
        );
        await this.sleep(waitMs);
      }

      try {
        const insertSql = `
          INSERT INTO pg.${schema}.${table} (${insertColumns})
          SELECT
            ${runId.toString()}::BIGINT as run_id,
            ${selectColumns},
            ${hashExpression} as row_hash
          FROM staging
          LIMIT ${limit} OFFSET ${offset};
        `;

        await this.executeQuery(connection, insertSql);

        // Count rows inserted (for this chunk)
        // DuckDB returns BigInt for COUNT(*), convert to Number
        const countResult = await this.executeQuery<{ count: number }>(
          connection,
          `SELECT COUNT(*) as count FROM staging LIMIT ${limit} OFFSET ${offset};`
        );

        return Number(countResult[0]?.count) || 0;
      } catch (error) {
        lastError = error as Error;
        if (attempt === maxRetries) {
          throw new Error(
            `Failed to insert chunk at offset ${offset} after ${maxRetries} retries: ${lastError.message}`
          );
        }
      }
    }

    // Should never reach here, but TypeScript needs this
    throw lastError || new Error('Unknown error during chunk insert');
  }

  /**
   * Sleep for specified milliseconds
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Ensure PostgreSQL database is attached (idempotent)
   * The connection is reused across multiple file loads, so we need to
   * check if pg is already attached before trying to attach again.
   */
  private async ensurePostgresAttached(connection: duckdb.Connection): Promise<void> {
    // Check if pg database is already attached
    const databases = await this.executeQuery<{ database_name: string }>(
      connection,
      `SELECT database_name FROM duckdb_databases() WHERE database_name = 'pg';`
    );

    if (databases.length > 0) {
      this.logger.debug('PostgreSQL database already attached as "pg"');
      return;
    }

    // Build PostgreSQL connection string and attach
    const pgConnectionString = this.buildPostgresConnectionString();
    await this.executeQuery(
      connection,
      `ATTACH '${pgConnectionString}' AS pg (TYPE postgres);`
    );
    this.logger.debug('PostgreSQL database attached as "pg"');
  }

  /**
   * Get or create DuckDB connection
   */
  private async getConnection(): Promise<duckdb.Connection> {
    if (!this.db) {
      this.db = await this.createDatabase();
    }

    return new Promise<duckdb.Connection>((resolve, reject) => {
      const connection = this.db!.connect();
      if (!connection) {
        reject(new Error('Failed to create DuckDB connection'));
      } else {
        resolve(connection);
      }
    });
  }

  /**
   * Create in-memory DuckDB database
   */
  private async createDatabase(): Promise<duckdb.Database> {
    return new Promise((resolve, reject) => {
      const db = new duckdb.Database(':memory:', (err) => {
        if (err) {
          reject(new Error(`Failed to create DuckDB instance: ${err.message}`));
        } else {
          this.logger.log('DuckDB instance created');
          resolve(db);
        }
      });
    });
  }

  /**
   * Execute a query on DuckDB connection
   */
  private async executeQuery<T = unknown>(connection: duckdb.Connection, sql: string): Promise<T[]> {
    return new Promise((resolve, reject) => {
      connection.all(sql, (err, rows) => {
        if (err) {
          reject(new Error(`DuckDB query failed: ${err.message}`));
        } else {
          resolve(rows as T[]);
        }
      });
    });
  }

  /**
   * Build PostgreSQL connection string from environment configuration
   */
  private buildPostgresConnectionString(): string {
    const host = this.configService.get<string>('database.host', 'localhost');
    const port = this.configService.get<number>('database.port', 5432);
    const user = this.configService.get<string>('database.user', 'postgres');
    const password = this.configService.get<string>('database.password', 'postgres');
    const dbName = this.configService.get<string>('database.name', 'appdb');
    const ssl = this.configService.get<boolean>('database.ssl', false);

    // URL-encode password to handle special characters
    const encodedPassword = encodeURIComponent(password);

    // Build SSL parameter
    const sslParam = ssl ? '?sslmode=require' : '';

    return `postgresql://${user}:${encodedPassword}@${host}:${port}/${dbName}${sslParam}`;
  }

  /**
   * Close DuckDB connection
   */
  private async closeConnection(): Promise<void> {
    if (!this.db) return;

    return new Promise((resolve, reject) => {
      this.db!.close((err) => {
        if (err) {
          this.logger.error(`Failed to close DuckDB: ${err.message}`);
          reject(err);
        } else {
          this.logger.log('DuckDB connection closed');
          this.db = null;
          resolve();
        }
      });
    });
  }
}
