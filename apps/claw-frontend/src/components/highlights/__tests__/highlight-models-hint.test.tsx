// A plan whose fewest and most picks are the same (Free: 3) must not read "Pick 3 to 3 AI models".
import { fireEvent, render, screen } from '@testing-library/react';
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
  {
    isLoading = false,
    isError = false,
    modelCount = 0,
    isPartial = false,
    retry = vi.fn(),
  }: ListState = {},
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
      groups: modelCount === 0 ? [] : [{ models: new Array<null>(modelCount).fill(null) }],
      rows: [],
      selected: [],
      visionCount: 0,
      query: '',
      setQuery: vi.fn(),
      seeingOnly: false,
      toggleSeeingOnly: vi.fn(),
      isLoading,
      isError,
      retry,
      isPartial,
      itemContent: () => null,
      remove: vi.fn(),
    },
  } as unknown as HighlightWizardStepProps['wizard'];
  render(<HighlightModelsStep wizard={wizard} />);
}

type ListState = {
  isLoading?: boolean;
  isError?: boolean;
  modelCount?: number;
  isPartial?: boolean;
  retry?: () => void;
};

describe('the empty model list on the AI judges step', () => {
  const noResults = englishT('common.noResults');

  it.each<[string, ListState]>([
    ['while loading', { isLoading: true }],
    ['with no models at all', {}],
  ])('does not say "No results" %s', (_name, state) => {
    renderHint(3, 5, 0, state);

    expect(screen.queryByText(noResults)).not.toBeInTheDocument();
  });

  it('says "No results" when the search or filter hid every model', () => {
    renderHint(3, 5, 0, { modelCount: 4 });

    expect(screen.getByText(noResults)).toBeInTheDocument();
  });
});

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
    renderHint(3, 3, 0, { isError: true });

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(englishT('common.noResults'))).not.toBeInTheDocument();
  });

  it('says when only part of the list could be checked, with a way to try again', () => {
    const retry = vi.fn();
    renderHint(3, 3, 0, { isPartial: true, retry });

    expect(screen.getByText('Some models could not be checked.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: englishT('common.retry') }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('says nothing about checking when every model was answered', () => {
    renderHint(3, 3);

    expect(screen.queryByText('Some models could not be checked.')).not.toBeInTheDocument();
  });

  it.each(Object.values(Locale))('%s words the partial list itself', (locale) => {
    const text = HIGHLIGHTS_BY_LOCALE[locale].wizard.modelsPartial;

    expect(text).toBeTruthy();
    if (locale !== Locale.EN) {
      expect(text).not.toBe(HIGHLIGHTS_BY_LOCALE[Locale.EN].wizard.modelsPartial);
    }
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

describe('the warning under too few picks', () => {
  it('is singular when one model is enough', () => {
    renderHint(1, 3);

    expect(screen.getByText('Pick at least 1 model to continue.')).toBeInTheDocument();
  });
});
