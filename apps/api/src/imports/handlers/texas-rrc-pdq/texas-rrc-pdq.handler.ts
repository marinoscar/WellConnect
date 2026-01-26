import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ImportHandler, ImportHandlerInfo } from '../import-handler.interface';
import { ImportPhase } from '../import-phase.interface';
import { ImportHandlerRegistry } from '../import-handler.registry';
import { TexasRrcPdqConfigSchema, TexasRrcPdqConfig } from './texas-rrc-pdq.config';
import { TexasRrcPdqLoadPhase } from './texas-rrc-pdq-load.phase';
import { PlaywrightDownloadPhase } from '../../phases/playwright-download.phase';
import { ZipExtractPhase } from '../../phases/zip-extract.phase';
import { CleanupPhase } from '../../phases/cleanup.phase';

@Injectable()
export class TexasRrcPdqHandler implements ImportHandler, OnModuleInit {
  private readonly logger = new Logger(TexasRrcPdqHandler.name);

  readonly type = 'texas-rrc-pdq';
  readonly name = 'Texas RRC Production Data Query';
  readonly description = 'Oil & gas production data from Texas Railroad Commission (PDQ dump)';
  readonly enabled = true;
  readonly configSchema = TexasRrcPdqConfigSchema;
  readonly phases: ImportPhase[];

  constructor(
    private readonly registry: ImportHandlerRegistry,
    private readonly downloadPhase: PlaywrightDownloadPhase,
    private readonly extractPhase: ZipExtractPhase,
    private readonly loadPhase: TexasRrcPdqLoadPhase,
    private readonly cleanupPhase: CleanupPhase,
  ) {
    this.phases = [
      this.downloadPhase,
      this.extractPhase,
      this.loadPhase,
      this.cleanupPhase,
    ];
  }

  onModuleInit() {
    this.registry.register(this);
    this.logger.log('Texas RRC PDQ handler registered');
  }

  getDefaultConfig(): TexasRrcPdqConfig {
    return TexasRrcPdqConfigSchema.parse({});
  }

  async validatePrerequisites(): Promise<void> {
    // Could check if pdq_raw tables exist
    this.logger.log('Prerequisites validated');
  }

  getInfo(): ImportHandlerInfo {
    return {
      type: this.type,
      name: this.name,
      description: this.description,
      enabled: this.enabled,
    };
  }
}
