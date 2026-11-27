import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { MediaProcessorService } from './media-processor.service.js';
import { QueueService } from './queue.service.js';

@Module({
  imports: [StorageModule],
  providers: [MediaProcessorService, QueueService],
  exports: [QueueService, MediaProcessorService],
})
export class QueueModule {}
