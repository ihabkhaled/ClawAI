import { Module } from '@nestjs/common';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { ChatThreadsController } from './controllers/chat-threads.controller';
import { ChatThreadsInternalController } from './controllers/chat-threads-internal.controller';
import { ChatThreadsService } from './services/chat-threads.service';
import { ChatThreadsRepository } from './repositories/chat-threads.repository';
import { ChatMessagesRepository } from '../chat-messages/repositories/chat-messages.repository';
import { DailyLimitService } from '../chat-messages/services/daily-limit.service';
import { ThreadSnapshotInternalController } from './controllers/thread-snapshot-internal.controller';
import { ThreadSnapshotService } from './services/thread-snapshot.service';
import { ShareAssetAdapter } from '../chat-shares/adapters/share-asset.adapter';
import { ChatSharesRepository } from '../chat-shares/repositories/chat-shares.repository';
import { ChatShareEventsService } from '../chat-shares/services/chat-share-events.service';
import { ShareAssetPublisherService } from '../chat-shares/services/share-asset-publisher.service';
import { ThreadShareRevocationService } from '../chat-shares/services/thread-share-revocation.service';
import { AttachmentInfoClient } from '../chat-messages/clients/attachment-info.client';

@Module({
  imports: [TunableSettingsModule],
  controllers: [
    ChatThreadsController,
    ChatThreadsInternalController,
    ThreadSnapshotInternalController,
  ],
  providers: [
    ChatThreadsService,
    ThreadSnapshotService,
    AttachmentInfoClient,
    ChatThreadsRepository,
    ChatMessagesRepository,
    DailyLimitService,
    // Closing the public link of a deleted chat. ChatSharesModule imports this module, so its stateless parts
    // are provided here instead of importing it back.
    ThreadShareRevocationService,
    ChatSharesRepository,
    ShareAssetPublisherService,
    ShareAssetAdapter,
    ChatShareEventsService,
  ],
  exports: [ChatThreadsService, ChatThreadsRepository],
})
export class ChatThreadsModule {}
