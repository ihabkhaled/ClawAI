import { describe, expect, it, vi } from 'vitest';

import { DeepResearchMessageState } from '../../enums/deep-research-state.enum';
import { DeepResearchFollowUpManager } from '../../managers/deep-research-follow-up.manager';
import { DeepResearchThreadSeedService } from '../deep-research-thread-seed.service';
import type { ChatMessage } from '../../../../generated/prisma';

const evidence = {
  jobId: 'job-1',
  topic: 'How heat pumps work',
  language: 'en',
  model: null,
  reportMarkdown: 'The report [1].',
  coverage: { searches: 1, linksSeen: 1, pagesRead: 1, pagesNotOpened: 0, languages: ['en'] },
  sources: [
    {
      index: 1,
      url: 'https://real.example/a',
      host: 'real.example',
      title: 'Real source',
      note: 'note',
      excerpt: 'excerpt',
      sourceType: 'NEWS',
      readRoute: 'LIVE',
      ownershipLabel: 'MAINSTREAM',
    },
  ],
};

function build(owner = 'user-1') {
  const stored: Array<Record<string, unknown>> = [];
  const client = { readEvidence: vi.fn().mockResolvedValue(evidence) };
  const messages = {
    findResearchMessage: vi.fn(() => Promise.resolve(stored[1] ?? null)),
    createResearchSeed: vi.fn(
      (question: Record<string, unknown>, report: Record<string, unknown>) => {
        stored.push(question, report);
        return Promise.resolve();
      },
    ),
  };
  const threads = { findById: vi.fn().mockResolvedValue({ id: 't', userId: owner }) };
  const service = new DeepResearchThreadSeedService(
    client as never,
    messages as never,
    threads as never,
  );
  return { service, client, messages, stored };
}

describe('use a research job in a new chat (30 Dec)', () => {
  it('starts the chat with the question and the report, so the next turn gets the sources', async () => {
    const t = build();

    await expect(t.service.seed('user-1', 't', 'job-1')).resolves.toEqual({ seeded: true });

    expect(t.stored[0]).toMatchObject({ role: 'USER', content: 'How heat pumps work' });
    expect(t.stored[1]).toMatchObject({ role: 'ASSISTANT', content: 'The report [1].' });
    const block = await new DeepResearchFollowUpManager(t.client as never).blockFor(
      'user-1',
      t.stored as unknown as ChatMessage[],
    );
    expect(block).toContain('https://real.example/a');
    expect(block).toContain('never cite a saved memory');
    expect(t.stored[1]?.['metadata']).toMatchObject({
      deepResearch: { jobId: 'job-1', state: DeepResearchMessageState.WRITTEN },
    });
  });

  it('adds nothing the second time', async () => {
    const t = build();
    await t.service.seed('user-1', 't', 'job-1');
    await expect(t.service.seed('user-1', 't', 'job-1')).resolves.toEqual({ seeded: false });
    expect(t.messages.createResearchSeed).toHaveBeenCalledTimes(1);
  });

  it("writes into nobody else's chat and reads nobody else's job", async () => {
    const other = build('someone-else');
    await expect(other.service.seed('user-1', 't', 'job-1')).rejects.toThrow();
    expect(other.client.readEvidence).not.toHaveBeenCalled();

    const gone = build();
    gone.client.readEvidence.mockResolvedValue(null);
    await expect(gone.service.seed('user-1', 't', 'job-9')).rejects.toThrow();
    expect(gone.messages.createResearchSeed).not.toHaveBeenCalled();
  });
});
