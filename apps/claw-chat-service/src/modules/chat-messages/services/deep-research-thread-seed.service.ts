import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { EntityNotFoundException } from '../../../common/errors';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DeepResearchClient } from '../clients/deep-research.client';
import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { deepResearchMetadata } from '../utilities/deep-research-metadata.utility';
import { sourcesOnlyMarkdown } from '../utilities/deep-research-report.utility';

/**
 * "Use in a new chat": puts the job's question and report into the chat. The chat then carries the job like the one it
 * was started in, so every later turn (and every surface, rule 59) gets the job's sources through
 * `DeepResearchFollowUpManager`. Without this the chat held nothing about the research.
 */
@Injectable()
export class DeepResearchThreadSeedService {
  constructor(
    private readonly client: DeepResearchClient,
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** Safe to repeat: a chat that already carries the job is left as it is. */
  async seed(userId: string, threadId: string, jobId: string): Promise<{ seeded: boolean }> {
    const thread = await this.threads.findById(threadId);
    if (thread === null || thread.userId !== userId) {
      throw new EntityNotFoundException('ChatThread', threadId);
    }
    // research-service answers for the job's owner only: another user's job reads as absent.
    const evidence = await this.client.readEvidence(
      jobId,
      userId,
      readChatSetting(this.settings, chatSettingsRegistry.settings.deepResearchStartTimeoutMs),
    );
    if (evidence === null || evidence.sources.length === 0) {
      throw new EntityNotFoundException('ResearchJob', jobId);
    }
    if ((await this.messages.findResearchMessage(threadId, jobId)) !== null) {
      return { seeded: false };
    }
    const model = evidence.model;
    await this.messages.createResearchSeed(
      { threadId, role: 'USER', content: evidence.topic },
      {
        threadId,
        role: 'ASSISTANT',
        content: evidence.reportMarkdown ?? sourcesOnlyMarkdown(evidence),
        ...(model === null ? {} : { provider: model.provider, model: model.model }),
        metadata: deepResearchMetadata({
          jobId,
          state:
            evidence.reportMarkdown === undefined
              ? DeepResearchMessageState.PARTIAL
              : DeepResearchMessageState.WRITTEN,
          ...(model === null ? {} : { provider: model.provider, model: model.model }),
        }),
      },
    );
    return { seeded: true };
  }
}
