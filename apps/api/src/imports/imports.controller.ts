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
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
} from '@nestjs/swagger';
import { Auth } from '../auth/decorators/auth.decorator';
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

@ApiTags('imports')
@Controller('imports')
export class ImportsController {
  constructor(
    private readonly importsService: ImportsService,
    private readonly handlerRegistry: ImportHandlerRegistry,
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
      data: jobs.map(j => this.importsService.toResponseDto(j)),
      total,
      page: dto.page,
      limit: dto.limit,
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
}
