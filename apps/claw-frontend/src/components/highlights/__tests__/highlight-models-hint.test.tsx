// A plan whose fewest and most picks are the same (Free: 3) must not read "Pick 3 to 3 AI models".
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightModelsStep } from '@/components/highlights/highlight-models-step';
import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { HIGHLIGHTS_BY_LOCALE } from '@/test/fixtures/highlights-by-locale.fixture';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { englishT, highlightConfig } from '@/utilities/__tests__/highlight-ui.fixture';
import { pluralText } from '@/utilities/plural-text.utility';

const KEY = 'highlights.wizard.modelsHintExact';

function renderHint(
  minModels: number,
  maxModels: number,
  minVisionModels = 0,
  isError = false,
): void {
  const wizard = {
    t: englishT,
    locale: 'en',
    config: {
      config: highlightConfig({
        limits: { ...highlightConfig().limits, minModels, maxModels, minVisionModels },
      }),
    },
    models: {
      groups: [],
      rows: [],
      selected: [],
      visionCount: 0,
      query: '',
      setQuery: vi.fn(),
      seeingOnly: false,
      toggleSeeingOnly: vi.fn(),
      isLoading: false,
      isError,
      retry: vi.fn(),
      itemContent: () => null,
      remove: vi.fn(),
    },
  } as unknown as HighlightWizardStepProps['wizard'];
  render(<HighlightModelsStep wizard={wizard} />);
}

describe('the model count hint on the AI judges step', () => {
  it('says one number when the fewest and the most picks are equal', () => {
    renderHint(3, 3);

    expect(screen.getByText('Pick 3 AI models.')).toBeInTheDocument();
    expect(screen.queryByText(/3 to 3/u)).not.toBeInTheDocument();
  });

  it('uses the singular for exactly one model', () => {
    renderHint(1, 1);

    expect(screen.getByText('Pick 1 AI model.')).toBeInTheDocument();
  });

  it('keeps the range when the numbers differ', () => {
    renderHint(3, 5);

    expect(screen.getByText('Pick 3 to 5 AI models.')).toBeInTheDocument();
  });

  it('does not say "no results" under the error text', () => {
    renderHint(3, 3, 0, true);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(englishT('common.noResults'))).not.toBeInTheDocument();
  });

  it('keeps the seeing-picks sentence after the exact number', () => {
    renderHint(3, 3, 2);

    expect(
      screen.getByText('Pick 3 AI models. At least 2 must be able to see images.'),
    ).toBeInTheDocument();
  });

  it.each(Object.values(Locale))(
    '%s has its own wording with every plural form its counts need',
    (locale) => {
      const forms = HIGHLIGHTS_BY_LOCALE[locale].wizard.modelsHintExact;
      const dictionary = getDictionary(locale);
      const t = (key: string, params?: Record<string, string | number>): string =>
        resolveTranslation(dictionary, key, params);

      for (let count = 1; count <= 12; count += 1) {
        const category = new Intl.PluralRules(locale).select(count);
        expect(forms[category], `${locale} ${category}`).toBeTruthy();
        const text = pluralText(t, locale, KEY, count);
        expect(text, `${locale} ${String(count)}`).not.toContain(KEY);
        expect(text, `${locale} ${String(count)}`).not.toContain('{');
      }
      expect(forms.other).toContain('{count}');
      if (locale !== Locale.EN) {
        expect(forms.other).not.toBe(HIGHLIGHTS_BY_LOCALE[Locale.EN].wizard.modelsHintExact.other);
      }
    },
  );

  it('counts Arabic and Russian in their own forms', () => {
    const arabic = HIGHLIGHTS_BY_LOCALE[Locale.AR].wizard.modelsHintExact;
    const russian = HIGHLIGHTS_BY_LOCALE[Locale.RU].wizard.modelsHintExact;

    expect(arabic.few).toContain('نماذج');
    expect(arabic.many).toContain('نموذجًا');
    expect(russian.one).toContain('модель');
    expect(russian.few).toContain('модели');
    expect(russian.many).toContain('моделей');
  });
});
