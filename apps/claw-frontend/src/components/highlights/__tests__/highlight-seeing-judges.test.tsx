// Owner decision 2026-12-01: any picks may start a Highlight job. The screens say who sees images,
// let the person filter for them, and say in plain words when the pictures are not double-checked.
import {
  HighlightAgreement,
  HighlightBoundaryQuality,
  HighlightVerificationStatus,
  ProductFeature,
} from '@claw/shared-types';
import type { HighlightEstimateResponse } from '@claw/shared-types';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { HighlightClipWhy } from '@/components/highlights/highlight-clip-why';
import { HighlightEstimateCard } from '@/components/highlights/highlight-estimate-card';
import { HighlightModelsStep } from '@/components/highlights/highlight-models-step';
import { HighlightProgress } from '@/components/highlights/highlight-progress';
import { Locale } from '@/enums/locale.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { useHighlightModelStep } from '@/hooks/highlights/use-highlight-model-step';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { allowedFeatureAccess } from '@/test/fixtures/feature-access.fixture';
import { HIGHLIGHTS_BY_LOCALE } from '@/test/fixtures/highlights-by-locale.fixture';
import type {
  HighlightProgressProps,
  HighlightWizardStepProps,
} from '@/types/highlight-component.types';
import {
  englishT,
  highlightClip,
  highlightConfig,
  highlightEstimate,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';
import { keepSeeingModelGroups } from '@/utilities/highlight-eligibility.utility';
import { highlightPriceLine } from '@/utilities/highlight-price.utility';
import { pluralText } from '@/utilities/plural-text.utility';

vi.mock('@/lib/i18n/use-translation', async () => {
  const fixture = await import('@/utilities/__tests__/highlight-ui.fixture');
  return { useTranslation: () => ({ t: fixture.englishT, locale: 'en' }) };
});

const GROUPS = [
  {
    provider: 'OLLAMA',
    label: 'Ollama',
    models: [
      {
        provider: 'OLLAMA',
        model: 'gemma4:31b',
        displayName: 'gemma4:31b',
        capabilities: [ModelCapabilityBadge.Vision],
      },
      { provider: 'OLLAMA', model: 'gpt-oss:120b', displayName: 'gpt-oss:120b', capabilities: [] },
    ],
  },
  {
    provider: 'TEXT',
    label: 'Text only',
    models: [{ provider: 'TEXT', model: 'writer', displayName: 'writer' }],
  },
];

vi.mock('@/hooks/chat/use-available-models', () => ({
  useAvailableModels: () => ({ groupedModels: [], isLoading: false }),
}));
vi.mock('@/hooks/highlights/use-highlight-model-eligibility', () => ({
  useHighlightModelEligibility: () => ({
    groups: GROUPS,
    isLoading: false,
    isError: false,
    retry: vi.fn(),
  }),
}));

const NOTICE =
  'Fewer than 2 of your picks can see images. Clips are chosen from the speech and ClawAI’s notes about the picture, and your models do not double-check the pictures. You can still start.';

const limitsWith = (minVisionModels: number) =>
  highlightConfig({ limits: { ...highlightConfig().limits, minVisionModels } });

function pick(model: string, seesImages: boolean) {
  return { provider: 'P', model, label: model, seesImages };
}

function modelsStep(input: {
  seeing: boolean[];
  minVision?: number;
  seeingOnly?: boolean;
  toggle?: () => void;
}): void {
  const selected = input.seeing.map((sees, index) => pick(`model-${String(index)}`, sees));
  const wizard = {
    t: englishT,
    locale: 'en',
    config: { config: limitsWith(input.minVision ?? 0) },
    models: {
      groups: GROUPS,
      isLoading: false,
      isError: false,
      retry: vi.fn(),
      query: '',
      setQuery: vi.fn(),
      rows: [],
      itemContent: () => null,
      selected,
      visionCount: input.seeing.filter(Boolean).length,
      seeingOnly: input.seeingOnly ?? false,
      toggleSeeingOnly: input.toggle ?? vi.fn(),
      remove: vi.fn(),
    },
  } as unknown as HighlightWizardStepProps['wizard'];
  render(<HighlightModelsStep wizard={wizard} />);
}

describe('the AI judges step', () => {
  it('labels the picked chips that see images, in the text and the spoken name', () => {
    modelsStep({ seeing: [true, false, false] });

    expect(screen.getAllByTestId('model-sees-images')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Remove model-0, Sees images' })).toHaveTextContent(
      'Sees images',
    );
    expect(screen.getByRole('button', { name: 'Remove model-1' })).toBeInTheDocument();
  });

  it('has a "Sees images" filter with a 44px target that says whether it is on', async () => {
    const toggle = vi.fn();
    modelsStep({ seeing: [], toggle });

    const filter = screen.getByRole('button', { name: 'Sees images' });
    expect(filter).toHaveAttribute('aria-pressed', 'false');
    expect(filter).toHaveClass('min-h-11');
    await userEvent.click(filter);
    expect(toggle).toHaveBeenCalledOnce();
  });

  it.each([[[false, false, false]], [[true, false, false]]])(
    'explains in plain words, never as an error, with picks seeing %s',
    (seeing) => {
      modelsStep({ seeing });

      expect(notice()).toHaveTextContent(NOTICE);
      expect(notice()).toHaveAttribute('role', 'note');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('says nothing with 2 seeing picks, or before anything is picked', () => {
    modelsStep({ seeing: [true, true, false] });
    noNotice();
  });

  it('asks for no seeing pick when the policy asks for none', () => {
    modelsStep({ seeing: [] });

    expect(screen.getByText('Pick 3 to 5 AI models.')).toBeInTheDocument();
    noNotice();
  });

  it("states an administrator's minimum, and does not say the picks are enough below it", () => {
    modelsStep({ seeing: [true, false, false], minVision: 2 });

    expect(
      screen.getByText('Pick 3 to 5 AI models. At least 2 must be able to see images.'),
    ).toBeInTheDocument();
    noNotice();
  });
});

describe('useHighlightModelStep: the "Sees images" filter', () => {
  it('narrows the list only: picks keep their labels and the counts keep every model', () => {
    const picks = [
      { provider: 'OLLAMA', model: 'gemma4:31b' },
      { provider: 'TEXT', model: 'writer' },
    ];
    const { result } = renderHook(() => useHighlightModelStep(picks, 5, vi.fn(), englishT, true), {
      wrapper: createHighlightWrapper(),
    });
    const modelRows = (): string[] =>
      result.current.rows.flatMap((row) => (row.kind === 'model' ? [row.model.model] : []));

    expect(modelRows()).toEqual(['gemma4:31b', 'gpt-oss:120b', 'writer']);
    act(() => result.current.toggleSeeingOnly());

    expect(result.current.seeingOnly).toBe(true);
    expect(modelRows()).toEqual(['gemma4:31b']);
    expect(result.current.selected.map((item) => [item.model, item.seesImages])).toEqual([
      ['gemma4:31b', true],
      ['writer', false],
    ]);
    expect(result.current.visionCount).toBe(1);
    expect(result.current.groups).toHaveLength(2);
  });

  it('drops a provider heading that has no seeing model', () => {
    expect(keepSeeingModelGroups(GROUPS).map((group) => group.provider)).toEqual(['OLLAMA']);
  });
});

const UPLOAD_NOTE =
  'Automatic YouTube upload needs that picture check, so nothing is uploaded automatically with these picks. You can still upload any clip yourself.';

const notice = (): HTMLElement => screen.getByTestId('highlight-frames-notice');
const noNotice = (): void => expect(screen.queryByTestId('highlight-frames-notice')).toBeNull();

function priceStep(estimate: HighlightEstimateResponse, minVision = 0, autoUpload = false): void {
  const wizard = {
    t: englishT,
    form: { publish: { autoUpload } },
    locale: 'en',
    config: { config: limitsWith(minVision) },
    estimate: { estimate, isLoading: false, error: null, refresh: vi.fn() },
    start: {
      approvedText: '50.00',
      setApprovedText: vi.fn(),
      approvedMaxMicroUsd: 50_000_000,
      canStart: true,
      isStarting: false,
      error: null,
      start: vi.fn(),
    },
  } as unknown as HighlightWizardStepProps['wizard'];
  render(<HighlightEstimateCard wizard={wizard} />);
}

const estimateSeeing = (seeing: number): HighlightEstimateResponse =>
  highlightEstimate({
    models: [0, 1, 2].map((index) => ({
      provider: 'GEMINI',
      model: `m${String(index)}`,
      supportsVision: index < seeing,
      refusal: null,
    })),
  });

describe('the price step', () => {
  it.each([0, 1])('shows the notice and no error with %i seeing picks', (seeing) => {
    priceStep(estimateSeeing(seeing));

    expect(notice()).toHaveTextContent(NOTICE);
    expect(notice()).not.toHaveTextContent(UPLOAD_NOTE);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start' })).toBeEnabled();
  });

  // Automatic upload only takes a clip whose frame check passed: say so before the start.
  it('says nothing will upload by itself when automatic upload is on', () => {
    priceStep(estimateSeeing(1), 0, true);

    expect(notice()).toHaveTextContent(UPLOAD_NOTE);
  });

  it('says nothing with 2 seeing picks', () => {
    priceStep(estimateSeeing(2), 0, true);
    noNotice();
  });

  it("shows only the error below an administrator's own minimum", () => {
    priceStep(estimateSeeing(1), 2);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'At least 2 of your models must be able to see images.',
    );
    noNotice();
  });

  it('shows one figure when both ends of the price are equal', () => {
    priceStep(highlightEstimate({ lowMicroUsd: 70_000, highMicroUsd: 70_000 }));

    const price = screen.getByTestId('highlight-estimate-range');
    expect(price).toHaveTextContent(/^About \$0\.07\d*$/u);
    expect(price.textContent).not.toContain(' to ');
  });

  it('treats two amounts that read the same as one figure', () => {
    const line = highlightPriceLine(
      { lowMicroUsd: 1_000_000, highMicroUsd: 1_000_001 },
      englishT,
      'en',
    );
    expect(line).not.toContain(' to ');
    expect(
      highlightPriceLine({ lowMicroUsd: 1_000_000, highMicroUsd: 2_000_000 }, englishT, 'en'),
    ).toContain(' to ');
  });

  it('says "1 minute", not "1 minutes"', () => {
    priceStep(highlightEstimate({ sourceMinutes: 1 }));

    expect(screen.getByText(/1 minute of video/u)).toBeInTheDocument();
    expect(screen.queryByText(/1 minutes/u)).toBeNull();
  });
});

describe('the minutes line in all 13 languages', () => {
  const COUNTS = [0, 1, 2, 3, 5, 11, 21, 22, 100, 101];

  it.each(Object.values(Locale))('%s has a counted phrase for every number', (locale) => {
    const t = (key: string, params?: Record<string, string | number>): string =>
      resolveTranslation(getDictionary(locale), key, params);
    const forms = HIGHLIGHTS_BY_LOCALE[locale].estimate.sourceMinutes;

    expect(Object.keys(forms).sort()).toEqual(['few', 'many', 'one', 'other', 'two', 'zero']);
    for (const count of COUNTS) {
      const text = pluralText(t, locale, 'highlights.estimate.sourceMinutes', count);
      expect(text).toContain(String(count));
      expect(text).not.toContain('{');
      expect(text).not.toContain('highlights.');
    }
  });

  it.each([
    [Locale.EN, 1, '1 minute of video'],
    [Locale.EN, 2, '2 minutes of video'],
    [Locale.DE, 1, '1 Minute Video'],
    [Locale.RU, 1, '1 минута видео'],
    [Locale.RU, 2, '2 минуты видео'],
    [Locale.RU, 5, '5 минут видео'],
    [Locale.RU, 21, '21 минута видео'],
    [Locale.AR, 2, '2 دقيقتان من الفيديو'],
    [Locale.AR, 5, '5 دقائق من الفيديو'],
    [Locale.FR, 1, '1 minute de vidéo'],
  ])('%s writes %i as expected', (locale, count, expected) => {
    const t = (key: string, params?: Record<string, string | number>): string =>
      resolveTranslation(getDictionary(locale), key, params);

    expect(pluralText(t, locale, 'highlights.estimate.sourceMinutes', count)).toBe(expected);
  });
});

const JOB_NOTICE =
  'Your models do not double-check the pictures in this job, because fewer than 2 of them can see images. Clips are chosen from the speech and ClawAI’s notes about the picture.';

function jobView(seeing: number, autoUpload = false): void {
  const page = {
    t: englishT,
    locale: 'en',
    access: allowedFeatureAccess(ProductFeature.HIGHLIGHTS),
    config: { config: highlightConfig() },
    data: { activity: [], isReconnecting: false, isLost: false, refresh: vi.fn() },
    actions: { confirmingCancel: false, askCancel: vi.fn(), dismissCancel: vi.fn() },
    deletion: { pendingId: null, ask: vi.fn(), dismiss: vi.fn() },
  } as unknown as HighlightProgressProps['page'];
  const models = [0, 1, 2].map((position) => ({
    position,
    provider: 'GEMINI',
    model: `m${String(position)}`,
    supportsVision: position < seeing,
  }));
  const publish = { ...highlightJob().publish, autoUpload };
  render(<HighlightProgress page={page} job={highlightJob({ models, publish })} />);
}

describe('the job view', () => {
  it.each([0, 1])('says the frames were not checked with %i seeing judges', (seeing) => {
    jobView(seeing);
    expect(notice()).toHaveTextContent(JOB_NOTICE);
    expect(notice()).not.toHaveTextContent(UPLOAD_NOTE);
  });

  it('adds that nothing uploads by itself on a job with automatic upload', () => {
    jobView(1, true);
    expect(notice()).toHaveTextContent(UPLOAD_NOTE);
  });

  it('says nothing with 2 seeing judges', () => {
    jobView(2, true);
    noNotice();
  });

  it.each([
    [HighlightVerificationStatus.UNAVAILABLE, true],
    [HighlightVerificationStatus.PASS, false],
  ])('marks a clip whose frame check is %s: %s', (verification, marked) => {
    const clip = highlightClip({
      explanation: {
        reason: 'A good moment',
        proposedBy: 2,
        jurorCount: 3,
        agreement: HighlightAgreement.HIGH,
        boundary: HighlightBoundaryQuality.SOFT,
        verification,
        flags: [],
        votes: [],
        evidence: [],
      },
    });
    render(<HighlightClipWhy clip={clip} t={englishT} />);

    expect(screen.queryByText('Pictures not checked by your models') !== null).toBe(marked);
  });
});
