import { z } from 'zod';

// =============================================================================
// User Settings Schema
// =============================================================================

export const userSettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  profile: z.object({
    displayName: z.string().max(100).optional(),
    useProviderImage: z.boolean(),
    customImageUrl: z.string().url().nullable().optional(),
  }),
});

export type UserSettingsDto = z.infer<typeof userSettingsSchema>;

// Partial schema for PATCH operations
export const userSettingsPatchSchema = userSettingsSchema.deepPartial();

// =============================================================================
// System Settings Schema
// =============================================================================

export const systemSettingsSchema = z.object({
  ui: z.object({
    allowUserThemeOverride: z.boolean(),
  }),
  features: z.record(z.string(), z.boolean()),
  imports: z.object({
    extractionStartYear: z.number().int().min(1900).max(2100).default(2023),
    chunkSizeBytes: z.number().int().min(1_048_576).max(10_737_418_240).default(524_288_000), // 1MB - 10GB, default 500MB
    maxRetries: z.number().int().min(0).max(10).default(3),
    retryWaitSeconds: z.number().int().min(1).max(300).default(5),
  }).default({
    extractionStartYear: 2023,
    chunkSizeBytes: 524_288_000,
    maxRetries: 3,
    retryWaitSeconds: 5,
  }),
});

export type SystemSettingsDto = z.infer<typeof systemSettingsSchema>;

// Partial schema for PATCH operations
export const systemSettingsPatchSchema = systemSettingsSchema.deepPartial();
