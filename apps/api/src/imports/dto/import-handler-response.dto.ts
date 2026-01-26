import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ImportHandlerSummaryDto {
  @ApiProperty({ example: 'texas-rrc-pdq' })
  type!: string;

  @ApiProperty({ example: 'Texas RRC Production Data Query' })
  name!: string;

  @ApiProperty({ example: 'Oil & gas production data from Texas Railroad Commission' })
  description!: string;

  @ApiProperty()
  enabled!: boolean;
}

export class ImportHandlerDetailDto extends ImportHandlerSummaryDto {
  @ApiPropertyOptional({ description: 'JSON Schema for configuration' })
  configSchema?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Default configuration values' })
  defaultConfig?: Record<string, unknown>;

  @ApiProperty({ description: 'List of phase names in execution order', type: [String] })
  phases!: string[];
}

export class ListHandlersResponseDto {
  @ApiProperty({ type: [ImportHandlerSummaryDto] })
  handlers!: ImportHandlerSummaryDto[];
}
