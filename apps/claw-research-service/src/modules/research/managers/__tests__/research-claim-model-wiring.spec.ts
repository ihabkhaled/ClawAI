import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HighlightModelApiStyle } from '@claw/shared-types';

import { ProviderSelectionMode } from '../../../../common/enums/provider-selection-mode.enum';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { DEFAULT_RESEARCH_TUNABLES } from '../../../tunable-settings/utilities/research-tunables.utility';
import { ClaimModelAssessmentManager } from '../../../validation/managers/claim-model-assessment.manager';
import { searchResultToEvidence } from '../../utilities/evidence-builder.utility';
import { ResearchManager } from '../research.manager';
import type { ClaimModelReply } from '../../../validation/types/claim-model.types';
import type { EvidenceBundle } from '../../types/evidence-bundle.types';

const SENTENCES = [
  'The city library now lends musical instruments to every cardholder.',
  'La bibliothèque municipale prête désormais des instruments de musique aux abonnés.',
];

const hits = SENTENCES.map((snippet, index) =>
  searchResultToEvidence({
    id: `s${String(index)}`,
    title: `Result ${String(index)}`,
    url: `https://site${String(index)}.example.com/library`,
    snippet,
    publishedAt: null,
    freshness: null,
    score: 0.9,
    providerKind: SearchProviderKind.OLLAMA_WEB,
  }),
);

type Reply = (timeoutMs: number) => Promise<ClaimModelReply>;

/** A real run with a real comparison step; only the model, the ledger and the search are fakes. */
function world(searchMs: number, reply: Reply) {
  const complete = vi.fn((_c: unknown, _k: unknown, _p: unknown, timeoutMs: number) =>
    reply(timeoutMs),
  );
  const claimModel = new ClaimModelAssessmentManager(
    {
      candidate: async () => ({ provider: 'GEMINI', modelAlias: 'm' }),
      choice: async () => ({
        connector: 'GEMINI',
        model: 'm',
        style: HighlightModelApiStyle.OPENAI_COMPAT,
        inputPerMillionMicroUsd: 100_000,
        outputPerMillionMicroUsd: 400_000,
      }),
      connection: async () => ({ apiKey: 'k', baseUrl: 'https://model.invalid' }),
      complete,
    } as never,
    { hold: async () => null, settle: async () => {} } as never,
    {
      current: async () => ({ settings: { claimCheckDailyCapMicroUsd: 1_000_000 }, plans: [] }),
    } as never,
  );
  const runs = {
    create: vi.fn(async () => ({ id: 'run-1' })),
    update: vi.fn(async (id: string, data: object) => ({ id, ...data })),
  };
  const multiQuery = {
    run: () =>
      new Promise((resolve) => {
        setTimeout(
          () =>
            resolve({
              items: hits,
              providerSelection: {
                providerId: 'p',
                providerName: 'Search',
                providerKind: SearchProviderKind.OLLAMA_WEB,
                selectionMode: ProviderSelectionMode.AUTO,
                fallbackUsed: false,
                attemptedProviders: ['Search'],
              },
            }),
          searchMs,
        );
      }),
  };
  const manager = new ResearchManager(
    runs as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    multiQuery as never,
    { loadThreadSources: async () => [], persistInBackground: vi.fn() } as never,
    undefined,
    undefined,
    undefined,
    claimModel,
  );
  const run = async (): Promise<{ waitedMs: number; bundle: EvidenceBundle }> => {
    const startedAt = Date.now();
    let answeredAt: number | null = null;
    const pending = manager
      .run('u1', {
        intent: 'Does the city library lend musical instruments?',
        workflow: ResearchWorkflowKind.SEARCH_ONLY,
        depth: 3,
      })
      .then(() => {
        answeredAt = Date.now();
      });
    for (let step = 0; step < 300 && answeredAt === null; step += 1) {
      await vi.advanceTimersByTimeAsync(500);
    }
    await pending;
    const data = runs.update.mock.calls.at(-1)?.[1] as unknown as { bundle: EvidenceBundle };
    return { waitedMs: Number(answeredAt) - startedAt, bundle: data.bundle };
  };
  return { run, complete };
}

const hangs: Reply = (timeoutMs) =>
  new Promise((resolve) => {
    setTimeout(
      () => resolve({ content: null, inputTokens: null, outputTokens: null, sent: true }),
      timeoutMs,
    );
  });

const matches: Reply = (() => {
  const queue = [
    '{"pairs":[{"a":"S1","b":"S2","relation":"SAME"}]}',
    '{"verdicts":[{"pair":"P1","verdict":"SAME"}]}',
  ];
  return () =>
    Promise.resolve({
      content: queue.shift() ?? '{}',
      inputTokens: 10,
      outputTokens: 10,
      sent: true,
    });
})();

describe('the claim comparison inside a research run (ADR-252)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('adds the matched claim, with no figure and in another language, to the bundle', async () => {
    const { run } = world(1_000, matches);

    const { bundle } = await run();

    expect(bundle.validation?.claims).toHaveLength(1);
    expect(bundle.validation?.claims[0]).toMatchObject({
      status: 'PARTIALLY_SUPPORTED',
      assessedBy: 'MODEL',
    });
  });

  it('gives a hanging model its share only, and the run goes out code-only', async () => {
    const { run } = world(1_000, hangs);

    const { waitedMs, bundle } = await run();

    expect(waitedMs).toBeLessThanOrEqual(14_000);
    expect(bundle.validation?.claims).toEqual([]);
    expect(bundle.items).toHaveLength(2);
  });

  it('never passes the run deadline: late in the run the model gets only what is left', async () => {
    const { run } = world(45_000, hangs);

    const { waitedMs } = await run();

    expect(waitedMs).toBeLessThanOrEqual(DEFAULT_RESEARCH_TUNABLES.runWorkDeadlineMs);
  });

  it('does not call the model when too little of the run is left', async () => {
    const { run, complete } = world(49_000, hangs);

    const { waitedMs } = await run();

    expect(complete).not.toHaveBeenCalled();
    expect(waitedMs).toBeLessThanOrEqual(50_000);
  });
});
