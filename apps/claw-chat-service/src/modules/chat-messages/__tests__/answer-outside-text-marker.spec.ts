import { describe, expect, it } from 'vitest';

import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import { ChatMessagesService } from '../services/chat-messages.service';
import type { AssembledContext } from '../types/context.types';
import { buildContextMetaPart } from '../utilities/assistant-metadata.utility';
import { deepResearchMetadata } from '../utilities/deep-research-metadata.utility';
import { startsTainted, usedOutsideText } from '../utilities/plugin-taint.utility';

// F2: an answer built from text the user did not write must leave the marker, so the next turn starts tainted
// (deep research reports and summaries, answers to turns with files). Unknown provenance asks.

function context(extra: Partial<AssembledContext> = {}): AssembledContext {
  return {
    userId: 'user-1',
    systemPrompt: 'Be brief.',
    threadMessages: [],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    ...extra,
  } as unknown as AssembledContext;
}

function storedContextMetadata(ctx: AssembledContext, fileIds: string[] | undefined) {
  const holder = { contextAssemblyManager: { injectedMemories: () => [] } };
  const build = Reflect.get(ChatMessagesService.prototype, 'buildStoredContextMetadata') as (
    ...args: unknown[]
  ) => Parameters<typeof buildContextMetaPart>[0];
  return build.call(holder, ctx, { content: 'a' }, fileIds);
}

describe('F2: assistant answers built from outside text carry the marker', () => {
  it('a deep research report (and its placeholder) says outside text went into it', () => {
    const meta = deepResearchMetadata({
      jobId: 'job-1',
      state: DeepResearchMessageState.WRITTEN,
      provider: 'GEMINI',
      model: 'big',
    });
    expect(meta['outsideTextUsed']).toBe(true);
    expect(usedOutsideText(meta)).toBe(true);
  });

  it('rows written before the marker existed still count: a report, its summary, an answer with files', () => {
    expect(usedOutsideText({ deepResearch: { jobId: 'j', state: 'WRITTEN' } })).toBe(true);
    expect(usedOutsideText({ type: 'deep_research_summary', summaryOf: 'm1' })).toBe(true);
    expect(usedOutsideText({ fileIds: ['f1'] })).toBe(true);
    expect(usedOutsideText({ fileIds: [], memoryCount: 0 })).toBe(false);
  });

  it('a follow-up after a deep research report starts tainted', () => {
    const next = context({
      threadMessages: [
        {
          role: 'ASSISTANT',
          content: 'The report.',
          metadata: { deepResearch: { jobId: 'j', state: 'WRITTEN' } },
        },
      ],
    } as unknown as Partial<AssembledContext>);
    expect(startsTainted(next)).toBe(true);
  });

  it('an answer to a turn with a file is marked, even a file the next turn will not re-read', () => {
    const withFile = storedContextMetadata(
      context({ requestedAttachmentCount: 1 } as Partial<AssembledContext>),
      ['f13'],
    );
    expect(buildContextMetaPart(withFile)['outsideTextUsed']).toBe(true);
    const notDelivered = storedContextMetadata(
      context({ oversizedFiles: [{ id: 'f9' }] } as unknown as Partial<AssembledContext>),
      undefined,
    );
    expect(buildContextMetaPart(notDelivered)['outsideTextUsed']).toBe(true);
  });

  it('a plain answer with no outside text is not marked', () => {
    const plain = storedContextMetadata(context(), []);
    expect(buildContextMetaPart(plain)).not.toHaveProperty('outsideTextUsed');
  });
});
