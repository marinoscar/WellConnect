import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

// Full replacement (PUT)
export const updateSystemSettingsSchema = z.object({
  ui: z.object({
    allowUserThemeOverride: z.boolean(),
  }),
  features: z.record(z.string(), z.boolean()),
  imports: z.object({
    extractionStartYear: z.number().int().min(1900).max(2100),
    chunkSizeBytes: z.number().int().min(1_048_576).max(10_737_418_240), // 1MB - 10GB
    maxRetries: z.number().int().min(0).max(10),
    retryWaitSeconds: z.number().int().min(1).max(300),
  }),
});

export class UpdateSystemSettingsDto extends createZodDto(
  updateSystemSettingsSchema,
) {}

// Partial update (PATCH)
export const patchSystemSettingsSchema = z.object({
  ui: z
    .object({
      allowUserThemeOverride: z.boolean().optional(),
    })
    .optional(),
  features: z.record(z.string(), z.boolean()).optional(),
  imports: z
    .object({
      extractionStartYear: z.number().int().min(1900).max(2100).optional(),
      chunkSizeBytes: z.number().int().min(1_048_576).max(10_737_418_240).optional(), // 1MB - 10GB
      maxRetries: z.number().int().min(0).max(10).optional(),
      retryWaitSeconds: z.number().int().min(1).max(300).optional(),
    })
    .optional(),
});

export class PatchSystemSettingsDto extends createZodDto(
  patchSystemSettingsSchema,
) {}
