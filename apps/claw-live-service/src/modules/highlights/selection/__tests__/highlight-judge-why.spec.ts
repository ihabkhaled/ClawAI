import { HighlightCategory, Locale } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type {
  HighlightJudgeReplyContext,
  HighlightStoredCandidate,
} from '../types/highlight-selection.types';
import { toHighlightJudgeVotes } from '../utilities/highlight-judge-reply.utility';

// From the first real job (2026-11-30): a judge's comment is shown to the user as the clip's "why",
// and it named the panel's internal candidate ids ("though largely duplicates c04's ending
// segment"). The user never sees those ids.
const candidate = (candidateKey: string): HighlightStoredCandidate =>
  ({
    id: `id-${candidateKey}`,
    candidateKey,
    startMs: 0,
    endMs: 30_000,
  }) as unknown as HighlightStoredCandidate;

const context = (language: Locale): HighlightJudgeReplyContext => ({
  batch: new Map(['c03', 'c04', 'c06'].map((key) => [key, candidate(key)])),
  allowed: [HighlightCategory.SURPRISING],
  language,
  imaged: new Set(),
});

const whyOf = (why: string, language: Locale = Locale.EN): string =>
  toHighlightJudgeVotes(
    [
      {
        candidateId: 'c03',
        hook: 7,
        payoff: 7,
        standalone: 7,
        categoryFit: 7,
        category: HighlightCategory.SURPRISING,
        keep: true,
        why,
      },
    ],
    context(language),
  )[0]?.why ?? 'no vote';

describe('a judge comment shown to the user', () => {
  it('keeps what it says about the clip and drops the part that names another candidate', () => {
    expect(
      whyOf(
        'Captures the surprising discovery of invisible cool flames, though largely duplicates c04’s ending segment.',
      ),
    ).toBe('Captures the surprising discovery of invisible cool flames.');
    expect(
      whyOf('Good segment on flameless burning, but redundant with the content in c04 and c06.'),
    ).toBe('Good segment on flameless burning.');
  });

  it('drops a whole sentence that is only about another candidate and keeps the rest', () => {
    expect(whyOf('A clear reveal with a strong payoff. Same as C06.')).toBe(
      'A clear reveal with a strong payoff.',
    );
  });

  it('leaves nothing rather than an internal id', () => {
    expect(whyOf('Duplicate of c04.')).toBe('');
  });

  it('works where the id touches letters of another script', () => {
    expect(whyOf('炎の説明がとても分かりやすいです。c04と重複しています。', Locale.JA)).toBe(
      '炎の説明がとても分かりやすいです。',
    );
  });

  it('leaves ordinary words and ids of nothing in the batch alone', () => {
    const why = 'Shows the C4 cluster and a c040 part number next to the flame.';

    expect(whyOf(why)).toBe(why);
  });
});
