import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../prisma/prisma.module';
import { ImportHandlerRegistry } from './handlers/import-handler.registry';
import { ImportsService } from './imports.service';
import { ImportsController } from './imports.controller';
import { PlaywrightDownloadPhase, ZipExtractPhase, CleanupPhase } from './phases';
import { ImportProcessingService } from './processing';
import { TexasRrcPdqHandler, TexasRrcPdqLoadPhase } from './handlers/texas-rrc-pdq';
import { ImportCleanupTask } from './tasks';

@Module({
  imports: [
    PrismaModule,
    ScheduleModule.forRoot(),
  ],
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
    ImportCleanupTask,
  ],
  exports: [
    ImportHandlerRegistry,
    ImportsService,
    ImportProcessingService,
  ],
})
export class ImportsModule {}
