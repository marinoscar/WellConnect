import { Module } from '@nestjs/common';
import { ImportHandlerRegistry } from './handlers/import-handler.registry';

@Module({
  imports: [],
  controllers: [],
  providers: [
    ImportHandlerRegistry,
  ],
  exports: [
    ImportHandlerRegistry,
  ],
})
export class ImportsModule {}
