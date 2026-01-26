import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ImportHandlerRegistry } from './handlers/import-handler.registry';
import { ImportsService } from './imports.service';
import { ImportsController } from './imports.controller';

@Module({
  imports: [PrismaModule],
  controllers: [ImportsController],
  providers: [
    ImportHandlerRegistry,
    ImportsService,
  ],
  exports: [
    ImportHandlerRegistry,
    ImportsService,
  ],
})
export class ImportsModule {}
