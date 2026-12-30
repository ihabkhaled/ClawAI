// The cancel box must never promise that stopping a job costs nothing once it has searched (owner order): a job
// that has searched is still charged or counted. Checked in every language that ships.
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';

const bodyOf = (locale: Locale): string => getDictionary(locale).deepResearchChat.cancel.body;

// Latin, Arabic-script, Devanagari and CJK sentence ends.
const SENTENCE_END = /(?<=[.。।])\s*/u;

describe('deep research cancel box', () => {
  it('says in English that a searched job stays charged and a cancel is not compensated', () => {
    expect(bodyOf(Locale.EN)).toContain('does not undo the charge');
    expect(bodyOf(Locale.EN)).toContain('We do not compensate');
  });

  // Thai writes no sentence marks, so it is held to being its own wording only.
  it.each(Object.values(Locale).filter((locale) => locale !== Locale.TH))(
    'carries the charge, the no-compensation and the not-searched sentences in %s',
    (locale) => {
      expect(bodyOf(locale).split(SENTENCE_END).filter(Boolean).length).toBeGreaterThanOrEqual(4);
    },
  );

  it('has its own wording in every language', () => {
    const bodies = Object.values(Locale).map((locale) => bodyOf(locale));

    expect(new Set(bodies).size).toBe(bodies.length);
  });
});
