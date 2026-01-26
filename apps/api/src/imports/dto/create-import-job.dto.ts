import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional, IsObject } from 'class-validator';

export class CreateImportJobDto {
  @ApiProperty({
    description: 'Handler type to use for this import',
    example: 'texas-rrc-pdq',
  })
  @IsString()
  @IsNotEmpty()
  handlerType!: string;

  @ApiPropertyOptional({
    description: 'Handler-specific configuration (optional, uses defaults if not provided)',
    example: { sourceUrl: 'https://example.com/data.zip' },
  })
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}
