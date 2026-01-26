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
  onProgress?: (loaded: number) => void;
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
   * Load a DSV file into PostgreSQL using DuckDB.
   * This method TRUNCATES the target table before loading (full refresh).
   * Files up to 12GB are handled without loading into memory.
   */
  async loadDsvToPostgres(options: DuckDbLoadOptions): Promise<bigint> {
    const { filePath, tableName, runId, minCycleYear, shouldFilterByCycleYear, onProgress } = options;
    const fileName = path.basename(filePath);

    this.logger.log(`Starting DuckDB load for ${fileName} -> ${tableName}`);

    let connection: duckdb.Connection | null = null;

    try {
      // Initialize DuckDB connection
      connection = await this.getConnection();

      // Install and load PostgreSQL extension
      await this.executeQuery(connection, 'INSTALL postgres;');
      await this.executeQuery(connection, 'LOAD postgres;');

      // Build PostgreSQL connection string
      const pgConnectionString = this.buildPostgresConnectionString();

      // Attach PostgreSQL database
      await this.executeQuery(
        connection,
        `ATTACH '${pgConnectionString}' AS pg (TYPE postgres);`
      );

      // Get column names from the DSV file header
      const columns = await this.getDsvColumns(connection, filePath);
      if (columns.length === 0) {
        throw new Error(`No columns found in ${fileName}`);
      }

      // Build column list (lowercase for PostgreSQL)
      const columnNames = columns.map(c => c.toLowerCase());

      // Build the SELECT clause with column aliasing (DSV uses UPPERCASE, Pg uses lowercase)
      const selectColumns = columns.map(col => `"${col}" AS ${col.toLowerCase()}`).join(', ');

      // Build the row_hash computation using MD5 of concatenated columns
      const hashExpression = `md5(concat_ws('|', ${columnNames.join(', ')}))`;

      // Build the column list for INSERT (run_id + columns + row_hash)
      const insertColumns = ['run_id', ...columnNames, 'row_hash'].join(', ');

      // Build WHERE clause for cycle year filtering
      const whereClause = shouldFilterByCycleYear && minCycleYear
        ? `WHERE TRY_CAST(cycle_year AS INTEGER) >= ${minCycleYear}`
        : '';

      // Split schema and table name
      const [schema, table] = tableName.split('.');

      // Truncate the table before loading (full refresh)
      this.logger.log(`Truncating ${tableName} before load...`);
      const truncateSql = `TRUNCATE TABLE pg.${schema}.${table};`;
      await this.executeQuery(connection, truncateSql);

      // Build and execute the INSERT statement
      const insertSql = `
        INSERT INTO pg.${schema}.${table} (${insertColumns})
        SELECT
          ${runId}::BIGINT as run_id,
          ${selectColumns},
          ${hashExpression} as row_hash
        FROM read_csv('${filePath.replace(/\\/g, '/')}',
          delim='}',
          header=true,
          ignore_errors=true,
          parallel=true,
          all_varchar=true
        )
        ${whereClause};
      `;

      this.logger.debug(`Executing DuckDB INSERT for ${fileName}`);
      await this.executeQuery(connection, insertSql);

      // Query the count of inserted rows from PostgreSQL
      const countResult = await this.executeQuery<{ count: string }>(
        connection,
        `SELECT COUNT(*)::VARCHAR as count FROM pg.${schema}.${table} WHERE run_id = ${runId};`
      );

      const rowsLoaded = BigInt(countResult[0]?.count || '0');
      this.logger.log(`Loaded ${rowsLoaded} rows from ${fileName} using DuckDB`);

      if (onProgress) {
        onProgress(Number(rowsLoaded));
      }

      return rowsLoaded;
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
