import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ImportJobStatus } from '@prisma/client';

export class ImportJobResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  handlerType!: string;

  @ApiProperty({ enum: ImportJobStatus })
  status!: ImportJobStatus;

  @ApiPropertyOptional()
  currentPhase?: string;

  @ApiPropertyOptional()
  currentFile?: string;

  @ApiProperty()
  totalFiles!: number;

  @ApiProperty()
  processedFiles!: number;

  @ApiProperty()
  totalRows!: string;  // BigInt as string

  @ApiProperty()
  processedRows!: string;  // BigInt as string

  @ApiPropertyOptional()
  config?: Record<string, unknown>;

  @ApiPropertyOptional()
  metadata?: Record<string, unknown>;

  @ApiPropertyOptional()
  downloadPath?: string;

  @ApiPropertyOptional()
  startedAt?: Date;

  @ApiPropertyOptional()
  completedAt?: Date;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty()
  createdById!: string;

  @ApiPropertyOptional()
  runId?: string;  // BigInt as string
}
