import { CachedSettingsReader } from '@claw/shared-settings';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import { ChatThreadsModule } from '../../chat-threads/chat-threads.module';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { CodingAgentChatsModule } from '../../coding-agent-chats/coding-agent-chats.module';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { TunableSettingsModule } from '../../tunable-settings/tunable-settings.module';
import { ChatMessagesModule } from '../chat-messages.module';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatMessagesService } from '../services/chat-messages.service';

const lane = (id: string, replyChoice?: string) => ({
  id,
  role: 'ASSISTANT',
  metadata: {
    parallelExecution: true,
    parallelGroupId: 'q-1',
    status: 'completed',
    ...(replyChoice === undefined ? {} : { replyChoice }),
  },
});

async function transcript(enabled: boolean): Promise<unknown[]> {
  const reader = await createLoadedSettingsReader(async () =>
    enabled ? [storedRow('chat.replyChoiceEnabled', 'true')] : [],
  );
  const rows = [lane('b', 'NOT_CHOSEN'), lane('a', 'CHOSEN')];
  const module = await Test.createTestingModule({
    providers: [
      ChatMessagesService,
      { provide: CachedSettingsReader, useValue: reader },
      {
        provide: ChatThreadsRepository,
        useValue: { findById: vi.fn().mockResolvedValue({ id: 'thread-1', userId: 'owner' }) },
      },
      {
        provide: ChatMessagesRepository,
        useValue: {
          findByThreadId: vi.fn().mockResolvedValue(rows),
          countByThreadId: vi.fn().mockResolvedValue(2),
        },
      },
    ],
  })
    .useMocker(() => ({}))
    .compile();
  const page = await module.get(ChatMessagesService).getMessages('thread-1', 'owner', {
    limit: 50,
  });
  return page.data;
}

describe('reply choice wiring', () => {
  it.each([ChatMessagesModule, ChatThreadsModule, CodingAgentChatsModule])(
    '%p gives its history reads the settings reader',
    (module) => {
      expect(Reflect.getMetadata('imports', module)).toContain(TunableSettingsModule);
    },
  );

  it('the transcript keeps both replies and says which can be picked', async () => {
    await expect(transcript(true)).resolves.toMatchObject([
      { id: 'b', metadata: { replyChoice: 'NOT_CHOSEN', canPickReply: true } },
      { id: 'a', metadata: { replyChoice: 'CHOSEN', canPickReply: true } },
    ]);
  });

  it('switched off, the transcript is what it was before the feature', async () => {
    await expect(transcript(false)).resolves.toEqual([lane('b'), lane('a')]);
  });
});
