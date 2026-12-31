import type { DeepResearchEvidence } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import { DEEP_RESEARCH_JOB_MONEY_SPENT_CODE } from '../../constants/deep-research.constants';
import type { DeepResearchReviewInput } from '../../types/deep-research-review.types';
import { citedEvidence } from '../../utilities/deep-research-review.utility';
import { DeepResearchSecondReviewManager } from '../deep-research-second-review.manager';

const source = (index: number) => ({
  index,
  url: `https://s${String(index)}.example.test/a`,
  host: `s${String(index)}.example.test`,
  title: `Source ${String(index)}`,
  note: '',
  excerpt: 'words '.repeat(100),
});
const evidence = {
  topic: 'Topic',
  language: 'en',
  sources: [source(1), source(2), source(3)],
} as unknown as DeepResearchEvidence;

const input = (report = 'A claim [1] and another [3].'): DeepResearchReviewInput => ({
  job: { userId: 'u1', jobId: 'job-1' } as never,
  evidence,
  report,
  model: { provider: 'OPENAI', model: 'other' },
  excerptChars: 400,
  evidenceTokens: 10_000,
  outputTokens: 500,
  words: 300,
  signal: new AbortController().signal,
});

const noMoney = (): Error =>
  new BusinessException('no room', DEEP_RESEARCH_JOB_MONEY_SPENT_CODE as never);

function build(answer: (prompt: string) => string | Error) {
  const call = vi.fn(async ({ prompt }: { prompt: string }) => {
    const planned = answer(prompt);
    if (planned instanceof Error) throw planned;
    return { content: planned };
  });
  const forRun = vi.fn(() => call);
  return { call, forRun, manager: new DeepResearchSecondReviewManager({ forRun } as never) };
}

describe('the cited text a reviewer is given', () => {
  it('holds only the sources the report cites, as many as fit', () => {
    const all = citedEvidence('[1] [3] [9]', evidence, { excerptChars: 400, tokens: 10_000 });

    expect(all).toContain('Source 1');
    expect(all).toContain('Source 3');
    expect(all).not.toContain('Source 2');
    expect(citedEvidence('[1]', evidence, { excerptChars: 400, tokens: 1 })).toBe('');
    expect(citedEvidence('no numbers', evidence, { excerptChars: 400, tokens: 10_000 })).toBe('');
  });
});

describe('the second review', () => {
  it('is granted on the option line and keeps only citations that exist', async () => {
    const t = build(() => 'Claim [1] holds. Claim [9] does not.');

    const review = await t.manager.review(input());

    expect(t.forRun).toHaveBeenCalledWith(
      'u1',
      expect.anything(),
      expect.objectContaining({ lineKey: 'SECOND_REVIEW' }),
    );
    expect(review?.model).toBe('other');
    expect(review?.text).toContain('[1]');
    expect(review?.text).not.toContain('[9]');
    expect(t.call).toHaveBeenCalledTimes(1);
  });

  it('asks again with less text only while the money does not cover the call', async () => {
    let calls = 0;
    const t = build(() => (++calls < 3 ? noMoney() : 'Fine.'));

    expect((await t.manager.review(input()))?.text).toBe('Fine.');
    expect(t.call).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['no size fits the money', () => noMoney(), 3],
    ['the model fails', () => new Error('boom'), 1],
    ['the answer is empty', () => '   ', 1],
  ])('gives nothing when %s', async (_name, answer, calls) => {
    const t = build(answer);

    expect(await t.manager.review(input())).toBeNull();
    expect(t.call).toHaveBeenCalledTimes(calls);
  });

  it('asks nothing for a report that cites no source', async () => {
    const t = build(() => 'x');

    expect(await t.manager.review(input('no numbers'))).toBeNull();
    expect(t.call).not.toHaveBeenCalled();
  });
});
