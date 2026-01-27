import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ImportJobStatus } from '@prisma/client';

export const listImportJobsSchema = z.object({
  handlerType: z.string().optional(),
  status: z.nativeEnum(ImportJobStatus).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export class ListImportJobsDto extends createZodDto(listImportJobsSchema) {}
