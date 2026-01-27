# Data Imports

This document covers the data import system architecture, configuration, and usage.

## Overview

The import system is a handler-based, extensible framework for loading external datasets into the application. It supports multiple data sources through a plugin architecture where each import type is implemented as a handler with customizable phases.

**Key Features:**
- Handler-based plugin architecture for multiple data sources
- Event-driven async pipeline with real-time progress tracking
- Chunked bulk loading with DuckDB for large files (up to 12GB)
- Automatic retry with exponential backoff
- Server-Sent Events (SSE) for live progress streaming
- Admin-only access with full RBAC integration
- CLI and Web UI for management

---

## Quick Start

### CLI Usage

```bash
# List available import handlers
cd tools/app && npm run dev -- importer handlers

# Start a new import
cd tools/app && npm run dev -- importer start --handler texas-rrc-pdq

# List all import jobs
cd tools/app && npm run dev -- importer list

# Get job status
cd tools/app && npm run dev -- importer status <job-id>

# Stream logs in real-time
cd tools/app && npm run dev -- importer logs <job-id> -f

# Retry a failed job
cd tools/app && npm run dev -- importer retry <job-id>

# Cancel a running job
cd tools/app && npm run dev -- importer cancel <job-id>
```

### API Usage

```bash
# List available handlers
GET /api/imports/handlers

# Get handler details and configuration schema
GET /api/imports/handlers/texas-rrc-pdq

# Create a new import job
POST /api/imports/jobs
{
  "handlerType": "texas-rrc-pdq",
  "config": {}  # Optional handler-specific config
}

# Stream real-time progress (SSE)
# Note: EventSource cannot set Authorization header, use ?token=<jwt> query param
GET /api/imports/jobs/:id/stream?token=<jwt_token>

# Retry a failed job
POST /api/imports/jobs/:id/retry

# Cancel a running job
DELETE /api/imports/jobs/:id
```

---

## Architecture

### System Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           Trigger Sources                               │
├─────────────┬─────────────────┬─────────────────────────────────────────┤
│   Web UI    │   REST API      │         CLI (importer)                  │
└─────┬───────┴────────┬────────┴──────────────┬──────────────────────────┘
      │                │                       │
      ▼                ▼                       ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     API Layer (NestJS)                                  │
│   POST /api/imports/jobs                                                │
│   GET  /api/imports/jobs/:id/stream (SSE)                               │
└─────────────────────────────────┬───────────────────────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     Import Processing Service                           │
│   EventEmitter-driven async pipeline                                    │
├─────────────────────────────────────────────────────────────────────────┤
│  Phase 1: Download (Playwright headless browser)                        │
│  Phase 2: Extract (streaming unzip)                                     │
│  Phase 3: Parse & Load (batched inserts per DSV file)                   │
│  Phase 4: Cleanup (delete temp files)                                   │
└─────────────────────────────────┬───────────────────────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     PostgreSQL Database                                 │
│   ImportJob table (tracks progress)                                     │
│   pdq_raw.* tables (16 data tables)                                     │
│   core.* tables (conformed model)                                       │
└─────────────────────────────────────────────────────────────────────────┘
```

### Handler Plugin Architecture

Each import source is implemented as a handler that conforms to a common interface. This enables extensibility without modifying the core framework.

#### Handler Interface

```typescript
interface ImportHandler {
  /** Unique identifier (e.g., 'texas-rrc-pdq', 'oklahoma-occ') */
  readonly type: string;

  /** Human-readable name for UI display */
  readonly name: string;

  /** Description shown in UI when selecting import type */
  readonly description: string;

  /** Zod schema for handler-specific configuration */
  readonly configSchema: z.ZodSchema;

  /** Phases this handler executes (in order) */
  readonly phases: ImportPhase[];

  /** Default configuration values */
  getDefaultConfig(): Record<string, unknown>;

  /** Validate that prerequisites are met (e.g., DB tables exist) */
  validatePrerequisites(): Promise<void>;
}
```

#### Handler Registry

The registry service manages handler registration and lookup:

```typescript
@Injectable()
class ImportHandlerRegistry {
  private handlers = new Map<string, ImportHandler>();

  register(handler: ImportHandler): void {
    this.handlers.set(handler.type, handler);
  }

  get(type: string): ImportHandler | undefined {
    return this.handlers.get(type);
  }

  list(): ImportHandler[] {
    return Array.from(this.handlers.values());
  }
}
```

### Reusable Phase Components

The system provides reusable phase components that handlers can compose:

| Phase | Purpose | Reusable? |
|-------|---------|-----------|
| `PlaywrightDownloadPhase` | Download via headless browser | ✅ Yes |
| `HttpDownloadPhase` | Direct HTTP download | ✅ Yes (future) |
| `FtpDownloadPhase` | FTP/SFTP download | ✅ Yes (future) |
| `ZipExtractPhase` | Extract ZIP archives | ✅ Yes |
| `CsvParsePhase` | Parse CSV/DSV files | ✅ Yes (configurable delimiter) |
| `CleanupPhase` | Delete temp files | ✅ Yes |
| `TexasRrcPdqLoadPhase` | Load to pdq_raw.* tables | ❌ Handler-specific |

Each phase implements the `ImportPhase` interface:

```typescript
interface ImportPhase {
  execute(job: ImportJob, emitter: ProgressEmitter): Promise<void>;
  rollback?(job: ImportJob): Promise<void>;
}
```

---

## Texas RRC PDQ Handler

The first handler implementation imports oil & gas production data from the Texas Railroad Commission.

### Handler Definition

```typescript
@Injectable()
class TexasRrcPdqHandler implements ImportHandler {
  readonly type = 'texas-rrc-pdq';
  readonly name = 'Texas RRC Production Data Query';
  readonly description = 'Oil & gas production data from Texas Railroad Commission';

  readonly configSchema = z.object({
    sourceUrl: z.string().url(),
    downloadFileName: z.string().default('PDQ_DSV.zip'),
  });

  readonly phases = [
    new PlaywrightDownloadPhase(),   // Reusable
    new ZipExtractPhase(),            // Reusable
    new TexasRrcPdqLoadPhase(),       // Handler-specific
    new CleanupPhase(),               // Reusable
  ];

  getDefaultConfig() {
    return {
      sourceUrl: 'https://mft.rrc.texas.gov/link/...',
      downloadFileName: 'PDQ_DSV.zip',
    };
  }
}
```

### Processing Pipeline

The handler executes four phases sequentially:

1. **Download Phase** (Playwright)
   - Launches headless Chromium browser
   - Navigates to RRC MFT download page
   - Waits for download link to appear
   - Clicks and streams PDQ_DSV.zip to temp directory
   - Emits progress events every 1%
   - Verifies file integrity

2. **Extract Phase**
   - Streams ZIP extraction to avoid memory issues
   - Extracts 16 DSV files (~25GB uncompressed)
   - Emits progress as files are extracted

3. **Load Phase** (DuckDB + Chunking)
   - For each of 16 DSV files:
     - Counts total rows
     - Creates temporary staging table in DuckDB
     - Loads data in configurable chunks
     - Inserts chunks into PostgreSQL using `TRUNCATE + INSERT`
     - Applies cycle year filtering (see below)
     - Emits progress after each chunk
   - Creates `ingestion_run` record for lineage

4. **Cleanup Phase**
   - Deletes downloaded ZIP file
   - Deletes extracted DSV files
   - Removes temporary DuckDB staging tables

### Cycle Year Filtering

The handler supports filtering historical data by cycle year to optimize performance and reduce load times.

**Filtered Tables:**

| DSV File | Table | Filtered Column |
|----------|-------|-----------------|
| OG_COUNTY_CYCLE_DATA_TABLE.dsv | pdq_raw.og_county_cycle | `cycle_year` |
| OG_COUNTY_LEASE_CYCLE_DATA_TABLE.dsv | pdq_raw.og_county_lease_cycle | `cycle_year` |
| OG_DISTRICT_CYCLE_DATA_TABLE.dsv | pdq_raw.og_district_cycle | `cycle_year` |
| OG_FIELD_CYCLE_DATA_TABLE.dsv | pdq_raw.og_field_cycle | `cycle_year` |
| OG_LEASE_CYCLE_DATA_TABLE.dsv | pdq_raw.og_lease_cycle | `cycle_year` |
| OG_LEASE_CYCLE_DISP_DATA_TABLE.dsv | pdq_raw.og_lease_cycle_disp | `cycle_year` |
| OG_OPERATOR_CYCLE_DATA_TABLE.dsv | pdq_raw.og_operator_cycle | `cycle_year` |

**Configuration:**
- Set `imports.extractionStartYear` in system settings (default: 2023)
- Only rows with `cycle_year >= extractionStartYear` are loaded
- Example: Setting to 2024 loads only data from 2024 onwards

---

## Configuration

### Environment Variables

```bash
# Import settings
IMPORT_TEMP_DIR=/tmp/rrc-imports        # Temp directory for downloads
IMPORT_BATCH_SIZE=1000                   # Rows per batch insert (deprecated, see DuckDB chunking)
IMPORT_MAX_CONCURRENT_JOBS=1             # Prevent multiple simultaneous imports
IMPORT_CLEANUP_HOURS=24                  # Hours before cleaning stale jobs
```

### System Settings (Admin-Configurable)

The import system uses system settings for runtime configuration without code deployment.

#### General Import Settings

```typescript
{
  imports: {
    enabled: true,                    // Allow/disallow imports
    maxConcurrentJobs: 1,             // Limit concurrent imports
    extractionStartYear: 2023,        // Filter cycle tables (Texas RRC PDQ)
  }
}
```

#### DuckDB Chunking Settings

Large files (up to 12GB) are loaded in chunks for progress tracking and fault tolerance:

| Setting | Type | Default | Range | Description |
|---------|------|---------|-------|-------------|
| `chunkSizeBytes` | number | 524,288,000 (500MB) | 1MB - 10GB | Approximate size of each chunk. Larger chunks = fewer commits, smaller = more progress updates |
| `maxRetries` | number | 3 | 0-10 | Max retry attempts per chunk on transient failures |
| `retryWaitSeconds` | number | 5 | 1-300 | Base wait time between retries. Uses exponential backoff (5s, 10s, 20s...) |

**How Chunking Works:**

```
┌─────────────────────────────────────────────────────────────────┐
│                    DuckDB Chunked Load Flow                      │
├─────────────────────────────────────────────────────────────────┤
│  1. COUNT(*) FROM read_csv(file)           → totalRows          │
│  2. TRUNCATE pg.schema.table                                    │
│  3. CREATE TEMP TABLE staging AS SELECT FROM read_csv(file)     │
│  4. For chunk in 0..totalChunks:                                │
│     ├── INSERT INTO pg.table SELECT FROM staging LIMIT OFFSET   │
│     ├── If error → retry with exponential backoff               │
│     └── onProgress(loaded, total)                               │
│  5. DROP TABLE staging                                          │
└─────────────────────────────────────────────────────────────────┘
```

**Benefits:**
- Real-time progress updates (UI not frozen for 20+ minutes)
- Retry capability for transient network errors
- Avoids O(n²) performance from re-scanning CSV files
- Single file scan to create staging table, then fast LIMIT/OFFSET queries

**Example Configuration:**

```bash
# Via API
curl -X PATCH http://localhost:3636/api/system-settings \
  -H "Content-Type: application/json" \
  -d '{
    "imports": {
      "chunkSizeBytes": 100000000,
      "maxRetries": 5,
      "retryWaitSeconds": 10
    }
  }'
```

### Retry Mechanism

When a chunk fails to insert, the system uses exponential backoff:

```typescript
for (attempt = 0; attempt <= maxRetries; attempt++) {
  if (attempt > 0) {
    const waitMs = retryWaitSeconds * 1000 * Math.pow(2, attempt - 1);
    // Wait: 5s, 10s, 20s (exponential backoff)
    await sleep(waitMs);
    logger.warn(`Retry ${attempt}/${maxRetries} after ${waitMs}ms`);
  }

  try {
    await insertChunk(offset, limit);
    break; // Success
  } catch (error) {
    if (attempt === maxRetries) throw error;
  }
}
```

**Behavior on Failure:**
- Successfully inserted chunks are NOT rolled back
- Job is marked as `failed` after exhausting retries
- Checkpoint is saved after each completed phase for resume capability
- Retry the job to resume from the last completed phase (see [Checkpoint/Resume](#checkpointresume))

### Checkpoint/Resume

The import system saves checkpoints after each successful phase, enabling failed jobs to resume from where they left off instead of starting over.

#### How It Works

After each phase completes successfully, a checkpoint is saved to the job's `metadata` field containing:
- Last completed phase index and name
- Phase results (data produced by each phase)
- File state (paths and sizes for validation)

When retrying a job:
1. System checks if a valid checkpoint exists
2. Validates that checkpoint files still exist on disk
3. If valid, resumes from the next phase after the checkpoint
4. If invalid (files deleted), falls back to fresh start

#### Checkpoint Data Structure

```typescript
interface ImportJobCheckpoint {
  lastCompletedPhaseIndex: number;     // 0-based index
  lastCompletedPhaseName: string;      // e.g., "download", "extract"
  checkpointedAt: string;              // ISO timestamp
  phaseResults: {
    [phaseName: string]: {
      completedAt: string;
      data: Record<string, unknown>;   // Phase output data
    };
  };
  fileState?: {
    downloadPath?: string;
    downloadFileSize?: number;
    extractDir?: string;
    extractedFiles?: string[];
  };
}
```

#### Resume Behavior by Phase

| Failed During | Retry Behavior |
|---------------|----------------|
| Download | Starts from beginning (no checkpoint yet) |
| Extract | Skips download, resumes from extract |
| Load | Skips download and extract, resumes from load |
| Cleanup | Skips all phases, runs cleanup only |

#### Checkpoint Validation

Before resuming, the system validates checkpoint integrity:

1. **Download checkpoint**: Verifies downloaded file exists with correct size
2. **Extract checkpoint**: Verifies extract directory and all extracted files exist

If validation fails (e.g., temp files were deleted), the job automatically falls back to a fresh start.

#### Example: Retry with Resume

```bash
# Job failed during load phase
$ importer status abc123
Status: failed
Current Phase: load
Checkpoint: extract (download and extract completed)

# Retry - will resume from load phase
$ importer retry abc123
Resuming job abc123 from phase index 2 (load)
```

#### Metadata After Retry

```json
{
  "checkpoint": {
    "lastCompletedPhaseIndex": 1,
    "lastCompletedPhaseName": "extract",
    "phaseResults": { ... }
  },
  "retryCount": 2,
  "lastRetryAt": "2026-01-15T14:30:00Z",
  "lastRetryBy": "user-id-123"
}
```

---

## Progress Tracking

The system emits real-time progress events via Server-Sent Events (SSE).

### SSE Event Format

```typescript
// Progress update
interface ImportProgressEvent {
  type: 'progress';
  data: {
    phase: string;
    file?: string;
    progress: number;        // 0-100
    processedRows?: number;
    totalRows?: number;
    message: string;
  };
}

// Log message
interface ImportLogEvent {
  type: 'log';
  data: {
    level: 'info' | 'warn' | 'error';
    timestamp: string;
    message: string;
  };
}

// Completion event
interface ImportCompleteEvent {
  type: 'complete';
  data: {
    status: 'completed' | 'failed';
    runId?: number;
    error?: string;
    duration: number;
  };
}
```

### Progress Emission

Progress is emitted at multiple levels:

1. **Phase-level**: Download, extract, load, cleanup phases
2. **File-level**: Each DSV file being processed
3. **Chunk-level**: Each chunk loaded into the database

```typescript
// Example: Load phase emits chunk progress
const rowsLoaded = await this.duckDbService.loadDsvToPostgres({
  // ... options
  onProgress: (loaded, total) => {
    emitter.emit('import.file.progress', {
      jobId: job.id,
      file: fileName,
      loaded,   // Rows loaded so far
      total,    // Total rows in file
    });
  }
});
```

---

## API Reference

All endpoints require Admin role (`imports:read` or `imports:write` permissions).

### Handlers

#### List Available Handlers

```http
GET /api/imports/handlers
```

**Response:**
```json
{
  "handlers": [
    {
      "type": "texas-rrc-pdq",
      "name": "Texas RRC Production Data Query",
      "description": "Oil & gas production data from Texas Railroad Commission",
      "enabled": true
    }
  ]
}
```

#### Get Handler Details

```http
GET /api/imports/handlers/:type
```

**Response:**
```json
{
  "type": "texas-rrc-pdq",
  "name": "Texas RRC Production Data Query",
  "description": "Oil & gas production data...",
  "enabled": true,
  "configSchema": { /* JSON Schema */ },
  "defaultConfig": {
    "sourceUrl": "https://mft.rrc.texas.gov/...",
    "downloadFileName": "PDQ_DSV.zip"
  },
  "phases": ["download", "extract", "load", "cleanup"]
}
```

### Jobs

#### Create Import Job

```http
POST /api/imports/jobs
Content-Type: application/json

{
  "handlerType": "texas-rrc-pdq",
  "config": {}  // Optional handler-specific config
}
```

**Response:**
```json
{
  "id": "abc123-def456-...",
  "handlerType": "texas-rrc-pdq",
  "status": "pending",
  "createdAt": "2026-01-15T12:00:00Z"
}
```

#### List Import Jobs

```http
GET /api/imports/jobs?page=1&limit=20&handlerType=texas-rrc-pdq&status=completed
```

**Response:**
```json
{
  "data": [
    {
      "id": "abc123",
      "handlerType": "texas-rrc-pdq",
      "status": "completed",
      "currentPhase": "cleanup",
      "processedFiles": 16,
      "totalFiles": 16,
      "processedRows": 45234567,
      "totalRows": 45234567,
      "startedAt": "2026-01-15T12:00:00Z",
      "completedAt": "2026-01-15T12:15:34Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42
  }
}
```

#### Get Job Details

```http
GET /api/imports/jobs/:id
```

#### Stream Progress (SSE)

```http
GET /api/imports/jobs/:id/stream?token=<jwt_token>
Accept: text/event-stream
```

**Authentication:**
Since the EventSource API cannot set custom headers, authentication can be provided via:
1. Authorization header (preferred): `Authorization: Bearer <jwt_token>`
2. Query parameter (fallback): `?token=<jwt_token>`

**Stream Format:**
```
event: progress
data: {"phase":"loading","file":"OG_LEASE_CYCLE_DATA_TABLE.dsv","loaded":12500000,"total":28000000}

event: log
data: {"level":"info","timestamp":"2026-01-15T12:05:30Z","message":"Loaded chunk 25/56"}

event: complete
data: {"status":"completed","runId":42,"duration":934000}
```

#### Retry Failed Job

```http
POST /api/imports/jobs/:id/retry
```

**Behavior:**
- Only allowed if job status is `failed` or `cancelled`
- Resumes from checkpoint if available (skips completed phases)
- Falls back to fresh start if checkpoint files are missing
- Same job ID is reused (no new job created)
- Retry count tracked in metadata

#### Cancel Running Job

```http
DELETE /api/imports/jobs/:id
```

**Behavior:**
- Only allowed if job is running
- Sets status to `cancelled`
- Cleanup phase still executes to remove temp files

---

## CLI Reference

The CLI tool provides an interactive interface for managing imports.

### Commands

#### List Handlers

```bash
cd tools/app && npm run dev -- importer handlers
```

**Output:**
```
Available Import Handlers:
  texas-rrc-pdq    Texas RRC Production Data Query
                   Oil & gas production data from Texas Railroad Commission
```

#### Start Import

```bash
# Interactive handler selection
cd tools/app && npm run dev -- importer start

# Specify handler directly
cd tools/app && npm run dev -- importer start --handler texas-rrc-pdq

# With custom config (JSON)
cd tools/app && npm run dev -- importer start --handler texas-rrc-pdq --config '{"sourceUrl":"..."}'
```

**Output:**
```
Starting import: Texas RRC Production Data Query
Job ID: abc123-def456-...

Phase: Downloading
  [████████████░░░░░░░░░░░░░░░░░░] 42% | 1.7 GB / 4.0 GB | ETA: 3m 21s

Phase: Extracting
  [████████████████████████████████] 100% | 16 files extracted

Phase: Loading
  GP_COUNTY             [✓] 254 rows
  GP_DISTRICT           [✓] 14 rows
  OG_LEASE_CYCLE        [██████░░░░] 60% | 16.8M / 28M rows | 45,000 rows/s
  ...

Import completed successfully!
  Duration: 12m 34s
  Total rows: 45,234,567
  Run ID: 42
```

#### List Jobs

```bash
# List all jobs
cd tools/app && npm run dev -- importer list

# Filter by handler
cd tools/app && npm run dev -- importer list --handler texas-rrc-pdq

# Filter by status
cd tools/app && npm run dev -- importer list --status failed

# Limit results
cd tools/app && npm run dev -- importer list --limit 10
```

#### Get Job Status

```bash
cd tools/app && npm run dev -- importer status <job-id>
```

#### Stream Logs

```bash
# Follow logs in real-time
cd tools/app && npm run dev -- importer logs <job-id> -f

# View historical logs
cd tools/app && npm run dev -- importer logs <job-id>
```

#### Retry Failed Job

```bash
cd tools/app && npm run dev -- importer retry <job-id>
```

#### Cancel Running Job

```bash
cd tools/app && npm run dev -- importer cancel <job-id>
```

---

## Troubleshooting

### Common Issues

#### Import Stuck at "Downloading"

**Symptoms:** Job remains in `downloading` phase for extended period

**Causes:**
- Playwright browser failed to launch
- Download page changed structure
- Network timeout

**Solutions:**
1. Check logs: `importer logs <job-id> -f`
2. Verify `sourceUrl` in system settings is current
3. Ensure Docker has sufficient resources (4GB+ RAM)
4. Cancel and retry: `importer cancel <job-id>` then `importer retry <job-id>`

#### Chunk Insert Failures

**Symptoms:** Job fails with "Max retries exhausted" error

**Causes:**
- Database connection timeout
- Insufficient disk space
- Memory pressure

**Solutions:**
1. Increase `maxRetries` in system settings
2. Reduce `chunkSizeBytes` to insert smaller chunks
3. Check database connectivity: `docker compose logs db`
4. Verify disk space: `df -h`
5. Retry job after fixing: `importer retry <job-id>`

#### Missing Data After Import

**Symptoms:** Tables have fewer rows than expected

**Causes:**
- Cycle year filtering too aggressive
- Import cancelled before completion
- Data source changed

**Solutions:**
1. Check `extractionStartYear` in system settings
2. Verify job completed: `importer status <job-id>`
3. Review logs for skipped rows: `importer logs <job-id>`
4. Re-run import with updated settings

#### Out of Memory Errors

**Symptoms:** Job crashes during extract or load phase

**Causes:**
- Insufficient Docker memory
- `chunkSizeBytes` too large

**Solutions:**
1. Increase Docker Desktop memory allocation (6GB+ recommended)
2. Reduce `chunkSizeBytes` in system settings (try 100MB chunks)
3. Ensure `IMPORT_TEMP_DIR` has sufficient space (30GB+ free)

### Monitoring Import Jobs

#### Check Active Jobs

```bash
cd tools/app && npm run dev -- importer list --status running
```

#### Monitor Progress

```bash
cd tools/app && npm run dev -- importer logs <job-id> -f
```

#### Cleanup Stale Jobs

Stale jobs (running for more than `IMPORT_CLEANUP_HOURS`) are automatically cleaned up by a scheduled task. To force cleanup:

```bash
# Cancel long-running job
cd tools/app && npm run dev -- importer cancel <job-id>
```

---

## Adding New Import Handlers

To add support for a new data source:

### 1. Create Handler Class

```typescript
// src/imports/handlers/new-source/new-source.handler.ts
@Injectable()
export class NewSourceHandler implements ImportHandler {
  readonly type = 'new-source';
  readonly name = 'New Data Source';
  readonly description = 'Description of the data source';

  readonly configSchema = z.object({
    sourceUrl: z.string().url(),
    // ... handler-specific config
  });

  readonly phases = [
    // Compose from reusable phases or create custom ones
    new HttpDownloadPhase(),    // Reusable download
    new ZipExtractPhase(),       // Reusable extract
    new NewSourceLoadPhase(),    // Custom load phase
    new CleanupPhase(),          // Reusable cleanup
  ];

  getDefaultConfig() {
    return {
      sourceUrl: 'https://example.com/data.zip',
    };
  }

  async validatePrerequisites(): Promise<void> {
    // Check database tables exist, etc.
  }
}
```

### 2. Implement Custom Phases

```typescript
// src/imports/handlers/new-source/new-source-load.phase.ts
export class NewSourceLoadPhase implements ImportPhase {
  async execute(job: ImportJob, emitter: EventEmitter): Promise<void> {
    // Load data logic
    emitter.emit('import.phase.start', { jobId: job.id, phase: 'load' });

    // ... loading logic

    emitter.emit('import.phase.complete', { jobId: job.id, phase: 'load' });
  }
}
```

### 3. Register Handler

```typescript
// src/imports/handlers/new-source/new-source.module.ts
@Module({
  providers: [
    NewSourceHandler,
    {
      provide: 'NEW_SOURCE_HANDLER_INIT',
      useFactory: (registry: ImportHandlerRegistry, handler: NewSourceHandler) => {
        registry.register(handler);
      },
      inject: [ImportHandlerRegistry, NewSourceHandler],
    },
  ],
})
export class NewSourceImportModule {}

// Import in imports.module.ts
@Module({
  imports: [
    // ...
    NewSourceImportModule,
  ],
})
export class ImportsModule {}
```

### 4. Test Handler

```typescript
// src/imports/handlers/new-source/new-source.handler.spec.ts
describe('NewSourceHandler', () => {
  it('should register with correct type', () => {
    const handler = new NewSourceHandler();
    expect(handler.type).toBe('new-source');
  });

  it('should validate prerequisites', async () => {
    const handler = new NewSourceHandler();
    await expect(handler.validatePrerequisites()).resolves.not.toThrow();
  });
});
```

---

## Database Schema

### ImportJob Table

```typescript
model ImportJob {
  id             String          @id @default(uuid())
  handlerType    String          // e.g., 'texas-rrc-pdq'
  status         ImportJobStatus @default(pending)

  // Progress tracking
  currentPhase   String?         // Phase name from handler's phase list
  currentFile    String?         // Current file being processed
  totalFiles     Int             @default(0)
  processedFiles Int             @default(0)
  totalRows      BigInt          @default(0)
  processedRows  BigInt          @default(0)

  // Handler-specific config and metadata (flexible JSONB)
  config         Json?           // Handler configuration (validated against handler's configSchema)
  metadata       Json?           // Logs, errors, phase details

  // File management
  downloadPath   String?

  // Timestamps
  startedAt      DateTime?
  completedAt    DateTime?
  createdAt      DateTime        @default(now())
  updatedAt      DateTime        @updatedAt

  // Relations
  createdBy      User            @relation(fields: [createdById], references: [id])
  createdById    String
  runId          BigInt?         // FK to run.ingestion_run after successful load

  @@index([handlerType])
  @@map("import_jobs")
}

enum ImportJobStatus {
  pending
  downloading
  extracting
  loading
  cleanup
  completed
  failed
  cancelled
}
```

---

## RBAC Permissions

| Permission | Description | Default Roles |
|------------|-------------|---------------|
| `imports:read` | View import jobs and handlers | Admin |
| `imports:write` | Create, retry, and cancel import jobs | Admin |

### Checking Permissions

```typescript
// In a controller
@Post('jobs')
@RequirePermissions('imports:write')
async createJob(@Body() dto: CreateImportJobDto) {
  // ...
}
```

---

## Performance Considerations

### DuckDB vs. Direct PostgreSQL Inserts

The system uses DuckDB as an intermediate staging layer for several reasons:

1. **Efficient CSV Parsing**: DuckDB's `read_csv()` is highly optimized
2. **Memory Management**: Streaming from disk without loading entire file
3. **Chunked Loading**: Progress tracking without O(n²) re-scanning
4. **Type Inference**: Automatic schema detection

**Trade-offs:**
- Additional dependency (DuckDB)
- Temporary staging tables consume disk space
- Extra data movement (CSV → DuckDB → PostgreSQL)

**When to Use Direct Inserts:**
- Small files (<100MB)
- Simple CSV structure
- No progress tracking needed

### Optimizing for Large Files

For files larger than 5GB:

1. **Reduce Chunk Size**: Lower `chunkSizeBytes` to 100-200MB
2. **Increase Retries**: Set `maxRetries` to 5-10 for unstable networks
3. **Monitor Memory**: Ensure Docker has 6GB+ RAM allocated
4. **Disk Space**: Ensure 3x file size free space (compressed + extracted + staging)

### Concurrency Limits

By default, `IMPORT_MAX_CONCURRENT_JOBS=1` to prevent resource contention. Increase only if:
- Importing small files (<500MB)
- Database has sufficient CPU/memory
- Different handlers target different tables

---

## Design Decisions

1. **Handler-Based Plugin Architecture**
   - Each data source is a separate handler
   - Common phases are reusable across handlers
   - New handlers can be added without modifying core framework
   - Handler type stored on each job for proper routing

2. **Manual Trigger Only**
   - No scheduled imports (admin must trigger explicitly)
   - Prevents unexpected load on production database
   - Allows validation of system settings before import

3. **Chunked Bulk Loading**
   - Real-time progress updates for better UX
   - Fault tolerance with automatic retry
   - Avoids memory exhaustion on large files

4. **Event-Driven Pipeline**
   - Decouples phases from controller
   - Enables SSE streaming to multiple clients
   - Facilitates observability and debugging

5. **Cycle Year Filtering**
   - Performance optimization for large cycle tables
   - Admin-configurable via system settings
   - Reduces initial import time from hours to minutes
