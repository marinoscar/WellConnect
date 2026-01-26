import {
  updateSystemSettingsSchema,
  patchSystemSettingsSchema,
} from './update-system-settings.dto';

describe('UpdateSystemSettingsDto (PUT)', () => {
  describe('ui field', () => {
    it('should accept valid ui settings object', () => {
      const result = updateSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: true,
        },
        features: {},
        imports: {
          extractionStartYear: 2023,
          chunkSizeBytes: 524_288_000,
          maxRetries: 3,
          retryWaitSeconds: 5,
        },
      });

      expect(result.ui.allowUserThemeOverride).toBe(true);
    });

    it('should accept allowUserThemeOverride as false', () => {
      const result = updateSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: false,
        },
        features: {},
        imports: {
          extractionStartYear: 2023,
          chunkSizeBytes: 524_288_000,
          maxRetries: 3,
          retryWaitSeconds: 5,
        },
      });

      expect(result.ui.allowUserThemeOverride).toBe(false);
    });

    it('should reject ui without allowUserThemeOverride', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {},
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });

    it('should reject non-boolean allowUserThemeOverride', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: 'true',
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });

    it('should require ui field', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });
  });

  describe('features field', () => {
    it('should accept empty features object', () => {
      const result = updateSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: true,
        },
        features: {},
        imports: {
          extractionStartYear: 2023,
          chunkSizeBytes: 524_288_000,
          maxRetries: 3,
          retryWaitSeconds: 5,
        },
      });

      expect(result.features).toEqual({});
    });

    it('should accept features with boolean flags', () => {
      const result = updateSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: true,
        },
        features: {
          enableNotifications: true,
          enableAnalytics: false,
        },
        imports: {
          extractionStartYear: 2023,
          chunkSizeBytes: 524_288_000,
          maxRetries: 3,
          retryWaitSeconds: 5,
        },
      });

      expect(result.features).toEqual({
        enableNotifications: true,
        enableAnalytics: false,
      });
    });

    it('should reject features with non-boolean values', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {
            enableNotifications: 'true',
          },
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });

    it('should require features field', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });
  });

  describe('imports field', () => {
    it('should accept valid extractionStartYear', () => {
      const result = updateSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: true,
        },
        features: {},
        imports: {
          extractionStartYear: 2024,
          chunkSizeBytes: 524_288_000,
          maxRetries: 3,
          retryWaitSeconds: 5,
        },
      });

      expect(result.imports.extractionStartYear).toBe(2024);
    });

    it('should reject non-integer extractionStartYear', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023.5,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });

    it('should reject year before 1900', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 1899,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });

    it('should reject year after 2100', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2101,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        }),
      ).toThrow();
    });

    it('should require imports field', () => {
      expect(() =>
        updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
        }),
      ).toThrow();
    });
  });

  describe('imports chunk and retry settings', () => {
    describe('chunkSizeBytes', () => {
      it('should accept valid chunkSizeBytes value', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports.chunkSizeBytes).toBe(524_288_000);
      });

      it('should accept minimum chunkSizeBytes (1MB)', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 1_048_576,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports.chunkSizeBytes).toBe(1_048_576);
      });

      it('should accept maximum chunkSizeBytes (10GB)', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 10_737_418_240,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports.chunkSizeBytes).toBe(10_737_418_240);
      });

      it('should reject chunkSizeBytes below minimum', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 1_048_575,
              maxRetries: 3,
              retryWaitSeconds: 5,
            },
          }),
        ).toThrow();
      });

      it('should reject chunkSizeBytes above maximum', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 10_737_418_241,
              maxRetries: 3,
              retryWaitSeconds: 5,
            },
          }),
        ).toThrow();
      });

      it('should reject non-integer chunkSizeBytes', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 524_288_000.5,
              maxRetries: 3,
              retryWaitSeconds: 5,
            },
          }),
        ).toThrow();
      });
    });

    describe('maxRetries', () => {
      it('should accept valid maxRetries value', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports.maxRetries).toBe(3);
      });

      it('should accept minimum maxRetries (0)', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 0,
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports.maxRetries).toBe(0);
      });

      it('should accept maximum maxRetries (10)', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 10,
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports.maxRetries).toBe(10);
      });

      it('should reject maxRetries below minimum', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 524_288_000,
              maxRetries: -1,
              retryWaitSeconds: 5,
            },
          }),
        ).toThrow();
      });

      it('should reject maxRetries above maximum', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 524_288_000,
              maxRetries: 11,
              retryWaitSeconds: 5,
            },
          }),
        ).toThrow();
      });

      it('should reject non-integer maxRetries', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 524_288_000,
              maxRetries: 3.5,
              retryWaitSeconds: 5,
            },
          }),
        ).toThrow();
      });
    });

    describe('retryWaitSeconds', () => {
      it('should accept valid retryWaitSeconds value', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports.retryWaitSeconds).toBe(5);
      });

      it('should accept minimum retryWaitSeconds (1)', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 1,
          },
        });

        expect(result.imports.retryWaitSeconds).toBe(1);
      });

      it('should accept maximum retryWaitSeconds (300)', () => {
        const result = updateSystemSettingsSchema.parse({
          ui: {
            allowUserThemeOverride: true,
          },
          features: {},
          imports: {
            extractionStartYear: 2023,
            chunkSizeBytes: 524_288_000,
            maxRetries: 3,
            retryWaitSeconds: 300,
          },
        });

        expect(result.imports.retryWaitSeconds).toBe(300);
      });

      it('should reject retryWaitSeconds below minimum', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 524_288_000,
              maxRetries: 3,
              retryWaitSeconds: 0,
            },
          }),
        ).toThrow();
      });

      it('should reject retryWaitSeconds above maximum', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 524_288_000,
              maxRetries: 3,
              retryWaitSeconds: 301,
            },
          }),
        ).toThrow();
      });

      it('should reject non-integer retryWaitSeconds', () => {
        expect(() =>
          updateSystemSettingsSchema.parse({
            ui: {
              allowUserThemeOverride: true,
            },
            features: {},
            imports: {
              extractionStartYear: 2023,
              chunkSizeBytes: 524_288_000,
              maxRetries: 3,
              retryWaitSeconds: 5.5,
            },
          }),
        ).toThrow();
      });
    });
  });

  describe('complete settings object', () => {
    it('should accept valid complete settings', () => {
      const result = updateSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: true,
        },
        features: {
          enableNotifications: true,
          enableAdvancedFeatures: false,
        },
        imports: {
          extractionStartYear: 2023,
          chunkSizeBytes: 524_288_000,
          maxRetries: 3,
          retryWaitSeconds: 5,
        },
      });

      expect(result).toEqual({
        ui: {
          allowUserThemeOverride: true,
        },
        features: {
          enableNotifications: true,
          enableAdvancedFeatures: false,
        },
        imports: {
          extractionStartYear: 2023,
          chunkSizeBytes: 524_288_000,
          maxRetries: 3,
          retryWaitSeconds: 5,
        },
      });
    });
  });
});

describe('PatchSystemSettingsDto (PATCH)', () => {
  describe('ui field', () => {
    it('should make ui field optional', () => {
      const result = patchSystemSettingsSchema.parse({});

      expect(result.ui).toBeUndefined();
    });

    it('should accept ui with allowUserThemeOverride', () => {
      const result = patchSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: false,
        },
      });

      expect(result.ui?.allowUserThemeOverride).toBe(false);
    });

    it('should make allowUserThemeOverride optional in ui', () => {
      const result = patchSystemSettingsSchema.parse({
        ui: {},
      });

      expect(result.ui).toEqual({});
    });
  });

  describe('features field', () => {
    it('should make features field optional', () => {
      const result = patchSystemSettingsSchema.parse({});

      expect(result.features).toBeUndefined();
    });

    it('should accept features with boolean flags', () => {
      const result = patchSystemSettingsSchema.parse({
        features: {
          newFeature: true,
        },
      });

      expect(result.features).toEqual({
        newFeature: true,
      });
    });

    it('should reject features with non-boolean values', () => {
      expect(() =>
        patchSystemSettingsSchema.parse({
          features: {
            newFeature: 'yes',
          },
        }),
      ).toThrow();
    });
  });

  describe('imports field', () => {
    it('should make imports field optional', () => {
      const result = patchSystemSettingsSchema.parse({});

      expect(result.imports).toBeUndefined();
    });

    it('should accept partial imports with extractionStartYear', () => {
      const result = patchSystemSettingsSchema.parse({
        imports: {
          extractionStartYear: 2024,
        },
      });

      expect(result.imports?.extractionStartYear).toBe(2024);
    });

    it('should make extractionStartYear optional in imports', () => {
      const result = patchSystemSettingsSchema.parse({
        imports: {},
      });

      expect(result.imports).toEqual({});
    });

    it('should reject non-integer extractionStartYear', () => {
      expect(() =>
        patchSystemSettingsSchema.parse({
          imports: {
            extractionStartYear: 2023.5,
          },
        }),
      ).toThrow();
    });

    it('should reject year before 1900', () => {
      expect(() =>
        patchSystemSettingsSchema.parse({
          imports: {
            extractionStartYear: 1899,
          },
        }),
      ).toThrow();
    });

    it('should reject year after 2100', () => {
      expect(() =>
        patchSystemSettingsSchema.parse({
          imports: {
            extractionStartYear: 2101,
          },
        }),
      ).toThrow();
    });
  });

  describe('imports chunk and retry settings (PATCH)', () => {
    describe('chunkSizeBytes', () => {
      it('should accept valid chunkSizeBytes value', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            chunkSizeBytes: 524_288_000,
          },
        });

        expect(result.imports?.chunkSizeBytes).toBe(524_288_000);
      });

      it('should accept minimum chunkSizeBytes (1MB)', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            chunkSizeBytes: 1_048_576,
          },
        });

        expect(result.imports?.chunkSizeBytes).toBe(1_048_576);
      });

      it('should accept maximum chunkSizeBytes (10GB)', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            chunkSizeBytes: 10_737_418_240,
          },
        });

        expect(result.imports?.chunkSizeBytes).toBe(10_737_418_240);
      });

      it('should reject chunkSizeBytes below minimum', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              chunkSizeBytes: 1_048_575,
            },
          }),
        ).toThrow();
      });

      it('should reject chunkSizeBytes above maximum', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              chunkSizeBytes: 10_737_418_241,
            },
          }),
        ).toThrow();
      });

      it('should reject non-integer chunkSizeBytes', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              chunkSizeBytes: 524_288_000.5,
            },
          }),
        ).toThrow();
      });
    });

    describe('maxRetries', () => {
      it('should accept valid maxRetries value', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            maxRetries: 3,
          },
        });

        expect(result.imports?.maxRetries).toBe(3);
      });

      it('should accept minimum maxRetries (0)', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            maxRetries: 0,
          },
        });

        expect(result.imports?.maxRetries).toBe(0);
      });

      it('should accept maximum maxRetries (10)', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            maxRetries: 10,
          },
        });

        expect(result.imports?.maxRetries).toBe(10);
      });

      it('should reject maxRetries below minimum', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              maxRetries: -1,
            },
          }),
        ).toThrow();
      });

      it('should reject maxRetries above maximum', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              maxRetries: 11,
            },
          }),
        ).toThrow();
      });

      it('should reject non-integer maxRetries', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              maxRetries: 3.5,
            },
          }),
        ).toThrow();
      });
    });

    describe('retryWaitSeconds', () => {
      it('should accept valid retryWaitSeconds value', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            retryWaitSeconds: 5,
          },
        });

        expect(result.imports?.retryWaitSeconds).toBe(5);
      });

      it('should accept minimum retryWaitSeconds (1)', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            retryWaitSeconds: 1,
          },
        });

        expect(result.imports?.retryWaitSeconds).toBe(1);
      });

      it('should accept maximum retryWaitSeconds (300)', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            retryWaitSeconds: 300,
          },
        });

        expect(result.imports?.retryWaitSeconds).toBe(300);
      });

      it('should reject retryWaitSeconds below minimum', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              retryWaitSeconds: 0,
            },
          }),
        ).toThrow();
      });

      it('should reject retryWaitSeconds above maximum', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              retryWaitSeconds: 301,
            },
          }),
        ).toThrow();
      });

      it('should reject non-integer retryWaitSeconds', () => {
        expect(() =>
          patchSystemSettingsSchema.parse({
            imports: {
              retryWaitSeconds: 5.5,
            },
          }),
        ).toThrow();
      });
    });

    describe('partial updates (PATCH)', () => {
      it('should allow updating only chunkSizeBytes', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            chunkSizeBytes: 1_048_576_000,
          },
        });

        expect(result.imports).toEqual({
          chunkSizeBytes: 1_048_576_000,
        });
      });

      it('should allow updating only maxRetries', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            maxRetries: 5,
          },
        });

        expect(result.imports).toEqual({
          maxRetries: 5,
        });
      });

      it('should allow updating only retryWaitSeconds', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            retryWaitSeconds: 10,
          },
        });

        expect(result.imports).toEqual({
          retryWaitSeconds: 10,
        });
      });

      it('should allow updating multiple import settings at once', () => {
        const result = patchSystemSettingsSchema.parse({
          imports: {
            chunkSizeBytes: 2_097_152_000,
            maxRetries: 5,
            retryWaitSeconds: 10,
          },
        });

        expect(result.imports).toEqual({
          chunkSizeBytes: 2_097_152_000,
          maxRetries: 5,
          retryWaitSeconds: 10,
        });
      });
    });
  });

  describe('partial updates', () => {
    it('should accept empty object (all fields optional)', () => {
      const result = patchSystemSettingsSchema.parse({});

      expect(result).toEqual({});
    });

    it('should accept update with only ui field', () => {
      const result = patchSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: true,
        },
      });

      expect(result).toEqual({
        ui: {
          allowUserThemeOverride: true,
        },
      });
    });

    it('should accept update with only features field', () => {
      const result = patchSystemSettingsSchema.parse({
        features: {
          beta: true,
        },
      });

      expect(result).toEqual({
        features: {
          beta: true,
        },
      });
    });

    it('should accept update with only imports field', () => {
      const result = patchSystemSettingsSchema.parse({
        imports: {
          extractionStartYear: 2025,
        },
      });

      expect(result).toEqual({
        imports: {
          extractionStartYear: 2025,
        },
      });
    });

    it('should accept combination of partial fields', () => {
      const result = patchSystemSettingsSchema.parse({
        ui: {
          allowUserThemeOverride: false,
        },
        features: {
          experimental: true,
        },
        imports: {
          extractionStartYear: 2024,
        },
      });

      expect(result).toEqual({
        ui: {
          allowUserThemeOverride: false,
        },
        features: {
          experimental: true,
        },
        imports: {
          extractionStartYear: 2024,
        },
      });
    });
  });
});
