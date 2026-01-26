import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ImportHandlerRegistry } from './handlers/import-handler.registry';
import { ImportsService } from './imports.service';
import { ImportsController } from './imports.controller';
import { PlaywrightDownloadPhase, ZipExtractPhase, CleanupPhase } from './phases';
import { ImportProcessingService } from './processing';
import { TexasRrcPdqHandler, TexasRrcPdqLoadPhase } from './handlers/texas-rrc-pdq';

@Module({
  imports: [PrismaModule],
  controllers: [ImportsController],
  providers: [
    ImportHandlerRegistry,
    ImportsService,
    ImportProcessingService,
    PlaywrightDownloadPhase,
    ZipExtractPhase,
    CleanupPhase,
    TexasRrcPdqHandler,
    TexasRrcPdqLoadPhase,
  ],
  exports: [
    ImportHandlerRegistry,
    ImportsService,
    ImportProcessingService,
  ],
})
export class ImportsModule {}
