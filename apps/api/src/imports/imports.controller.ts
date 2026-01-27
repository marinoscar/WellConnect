import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  Query,
  HttpCode,
  HttpStatus,
  Sse,
  MessageEvent,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
} from '@nestjs/swagger';
import { Observable, Subject, filter, map, takeUntil, merge, fromEvent, interval } from 'rxjs';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Auth } from '../auth/decorators/auth.decorator';
import { AuthSse } from '../auth/decorators/auth-sse.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { PERMISSIONS } from '../common/constants/roles.constants';
import { User } from '@prisma/client';
import { ImportsService } from './imports.service';
import { ImportHandlerRegistry } from './handlers/import-handler.registry';
import {
  CreateImportJobDto,
  ListImportJobsDto,
  ImportJobResponseDto,
  ImportHandlerDetailDto,
  ListHandlersResponseDto,
} from './dto';
import {
  IMPORT_EVENTS,
  ImportProgressEvent,
  ImportCompleteEvent,
} from './events';

@ApiTags('imports')
@Controller('imports')
export class ImportsController {
  private readonly jobStreams = new Map<string, Subject<void>>();

  constructor(
    private readonly importsService: ImportsService,
    private readonly handlerRegistry: ImportHandlerRegistry,
    private readonly emitter: EventEmitter2,
  ) {}

  // ==================== Handler Endpoints ====================

  @Get('handlers')
  @Auth({ permissions: [PERMISSIONS.IMPORTS_READ] })
  @ApiOperation({ summary: 'List available import handlers' })
  @ApiResponse({ status: 200, type: ListHandlersResponseDto })
  listHandlers(): ListHandlersResponseDto {
    return { handlers: this.handlerRegistry.listInfo() };
  }

  @Get('handlers/:type')
  @Auth({ permissions: [PERMISSIONS.IMPORTS_READ] })
  @ApiOperation({ summary: 'Get handler details including config schema' })
  @ApiParam({ name: 'type', example: 'texas-rrc-pdq' })
  @ApiResponse({ status: 200, type: ImportHandlerDetailDto })
  @ApiResponse({ status: 404, description: 'Handler not found' })
  getHandler(@Param('type') type: string): ImportHandlerDetailDto {
    const handler = this.handlerRegistry.getOrThrow(type);
    return {
      ...handler.getInfo(),
      defaultConfig: handler.getDefaultConfig(),
      phases: handler.phases.map(p => p.name),
    };
  }

  // ==================== Job Endpoints ====================

  @Post('jobs')
  @Auth({ permissions: [PERMISSIONS.IMPORTS_WRITE] })
  @ApiOperation({ summary: 'Create a new import job' })
  @ApiResponse({ status: 201, type: ImportJobResponseDto })
  @ApiResponse({ status: 400, description: 'Invalid request or job already running' })
  async createJob(
    @Body() dto: CreateImportJobDto,
    @CurrentUser() user: User,
  ): Promise<ImportJobResponseDto> {
    const job = await this.importsService.createJob(dto, user);
    return this.importsService.toResponseDto(job);
  }

  @Get('jobs')
  @Auth({ permissions: [PERMISSIONS.IMPORTS_READ] })
  @ApiOperation({ summary: 'List import jobs' })
  @ApiResponse({ status: 200 })
  async listJobs(@Query() dto: ListImportJobsDto) {
    const { jobs, total } = await this.importsService.listJobs(dto);
    return {
      jobs: jobs.map(j => this.importsService.toResponseDto(j)),
      total,
      page: dto.page ? Number(dto.page) : 1,
      limit: dto.limit ? Number(dto.limit) : 20,
    };
  }

  @Get('jobs/:id')
  @Auth({ permissions: [PERMISSIONS.IMPORTS_READ] })
  @ApiOperation({ summary: 'Get import job details' })
  @ApiParam({ name: 'id', description: 'Job ID' })
  @ApiResponse({ status: 200, type: ImportJobResponseDto })
  @ApiResponse({ status: 404, description: 'Job not found' })
  async getJob(@Param('id') id: string): Promise<ImportJobResponseDto> {
    const job = await this.importsService.getJob(id);
    return this.importsService.toResponseDto(job);
  }

  @Post('jobs/:id/retry')
  @Auth({ permissions: [PERMISSIONS.IMPORTS_WRITE] })
  @ApiOperation({ summary: 'Retry a failed import job' })
  @ApiParam({ name: 'id', description: 'Job ID to retry' })
  @ApiResponse({ status: 201, type: ImportJobResponseDto })
  @ApiResponse({ status: 400, description: 'Job cannot be retried' })
  async retryJob(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ): Promise<ImportJobResponseDto> {
    const job = await this.importsService.retryJob(id, user);
    return this.importsService.toResponseDto(job);
  }

  @Delete('jobs/:id')
  @Auth({ permissions: [PERMISSIONS.IMPORTS_WRITE] })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cancel a running import job' })
  @ApiParam({ name: 'id', description: 'Job ID to cancel' })
  @ApiResponse({ status: 204, description: 'Job cancelled successfully' })
  @ApiResponse({ status: 400, description: 'Job cannot be cancelled' })
  async cancelJob(@Param('id') id: string): Promise<void> {
    await this.importsService.cancelJob(id);
  }

  @Get('jobs/:id/stream')
  @AuthSse({ permissions: [PERMISSIONS.IMPORTS_READ] })
  @ApiOperation({ summary: 'Stream job progress via SSE (supports token via query param)' })
  @ApiParam({ name: 'id', description: 'Job ID' })
  @ApiResponse({ status: 200, description: 'SSE stream of progress events' })
  @Sse()
  async streamJobProgress(@Param('id') id: string): Promise<Observable<MessageEvent>> {
    // Verify job exists
    await this.importsService.getJob(id);

    // Create a subject to signal stream end
    const endSubject = new Subject<void>();
    this.jobStreams.set(id, endSubject);

    // Create observables for each event type
    const progress$ = fromEvent(this.emitter, IMPORT_EVENTS.PROGRESS).pipe(
      filter((event: any): event is ImportProgressEvent => event.jobId === id),
      map((event): MessageEvent => ({
        type: 'progress',
        data: JSON.stringify(event),
      })),
    );

    const phaseStart$ = fromEvent(this.emitter, IMPORT_EVENTS.PHASE_START).pipe(
      filter((event: any) => event.jobId === id),
      map((event): MessageEvent => ({
        type: 'phase_start',
        data: JSON.stringify(event),
      })),
    );

    const phaseComplete$ = fromEvent(this.emitter, IMPORT_EVENTS.PHASE_COMPLETE).pipe(
      filter((event: any) => event.jobId === id),
      map((event): MessageEvent => ({
        type: 'phase_complete',
        data: JSON.stringify(event),
      })),
    );

    const fileProgress$ = fromEvent(this.emitter, IMPORT_EVENTS.FILE_PROGRESS).pipe(
      filter((event: any) => event.jobId === id),
      map((event): MessageEvent => ({
        type: 'file_progress',
        data: JSON.stringify(event),
      })),
    );

    const complete$ = fromEvent(this.emitter, IMPORT_EVENTS.COMPLETE).pipe(
      filter((event: any): event is ImportCompleteEvent => event.jobId === id),
      map((event): MessageEvent => ({
        type: 'complete',
        data: JSON.stringify(event),
      })),
    );

    // Heartbeat to keep connection alive
    const heartbeat$ = interval(30000).pipe(
      map((): MessageEvent => ({
        type: 'heartbeat',
        data: JSON.stringify({ timestamp: new Date().toISOString() }),
      })),
    );

    // Merge all streams and take until job completes or connection closes
    return merge(
      progress$,
      phaseStart$,
      phaseComplete$,
      fileProgress$,
      complete$,
      heartbeat$,
    ).pipe(
      takeUntil(endSubject),
    );
  }
}
