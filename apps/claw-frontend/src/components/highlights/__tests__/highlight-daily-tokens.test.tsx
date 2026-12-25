// ADR-257: Highlight jobs use the user's daily AI tokens. The price step shows the figure, a job
// paused on the allowance says so and points to the plans, and the refusal has its own words in
// every language.
import {
  HighlightErrorCode,
  HighlightJobStatus,
  HighlightPauseReason,
  ProductFeature,
} from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightEstimateCard } from '@/components/highlights/highlight-estimate-card';
import { HighlightProgress } from '@/components/highlights/highlight-progress';
import { ROUTES } from '@/constants/routes.constants';
import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { allowedFeatureAccess } from '@/test/fixtures/feature-access.fixture';
import type {
  HighlightProgressProps,
  HighlightWizardStepProps,
} from '@/types/highlight-component.types';
import {
  englishT,
  highlightConfig,
  highlightEstimate,
  highlightJob,
} from '@/utilities/__tests__/highlight-ui.fixture';
import {
  highlightErrorMessageKey,
  highlightRequestErrorMessage,
} from '@/utilities/highlight-format.utility';
import { highlightPauseMessageKey } from '@/utilities/highlight-job.utility';

// A reached monthly limit reads the wallet; unknown here, so no credit is offered.
vi.mock('@/hooks/credit/use-credit-wallet', () => ({
  useCreditWallet: () => ({ wallet: null }),
}));

function estimateCard(overrides: Parameters<typeof highlightEstimate>[0]): void {
  const wizard = {
    t: englishT,
    locale: 'en',
    config: { config: highlightConfig() },
    estimate: {
      estimate: highlightEstimate(overrides),
      isLoading: false,
      error: null,
      refresh: vi.fn(),
    },
    form: { publish: { autoUpload: false } },
    start: {
      approvedText: '50',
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

function progress(job: HighlightProgressProps['job'], isUsageLimitReached = false): void {
  const page = {
    isUsageLimitReached,
    t: englishT,
    locale: 'en',
    access: allowedFeatureAccess(ProductFeature.HIGHLIGHTS),
    config: { config: highlightConfig() },
    data: { activity: [], isReconnecting: false, isLost: false, refresh: vi.fn() },
    actions: {
      confirmingCancel: false,
      askCancel: vi.fn(),
      dismissCancel: vi.fn(),
      confirmCancel: vi.fn(),
      isCancelling: false,
      resumeText: '50.00',
      setResumeText: vi.fn(),
      canResume: true,
      resume: vi.fn(),
      isResuming: false,
    },
    deletion: {
      pendingId: null,
      ask: vi.fn(),
      dismiss: vi.fn(),
      confirm: vi.fn(),
      isDeleting: false,
    },
  } as unknown as HighlightProgressProps['page'];
  render(<HighlightProgress page={page} job={job} />);
}

describe('the price step shows the daily tokens', () => {
  it('says about how many of the user’s daily AI tokens the job uses, in a figure', () => {
    estimateCard({ dailyTokensEstimate: 473_408 });

    expect(screen.getByTestId('highlight-daily-tokens')).toHaveTextContent(
      'Uses up to about 473,408 of your daily AI tokens.',
    );
  });

  it('shows it for a Free job too, where ClawAI pays everything else', () => {
    estimateCard({
      dailyTokensEstimate: 120_000,
      modelsPaidByClawAi: true,
      lowMicroUsd: 0,
      highMicroUsd: 0,
    });

    expect(screen.getByText(/ClawAI pays for this video/u)).toBeInTheDocument();
    expect(screen.getByTestId('highlight-daily-tokens')).toHaveTextContent('120,000');
  });

  it('says nothing, and never "undefined", when an older server sends no figure', () => {
    estimateCard({});

    expect(screen.queryByTestId('highlight-daily-tokens')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('undefined');
  });
});

describe('a job paused on the token allowance', () => {
  const paused = (reason: HighlightPauseReason) =>
    highlightJob({ status: HighlightJobStatus.PAUSED_CREDITS, pauseReason: reason });

  it('says the day’s tokens are used, that nothing is lost, and links to the plans', () => {
    progress(paused(HighlightPauseReason.TOKENS));

    expect(screen.getByText(/daily AI tokens are used up/u)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is lost/u)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', ROUTES.PLAN);
    // Credit does not help here, so it is not offered.
    expect(screen.queryByRole('link', { name: 'Add credit' })).not.toBeInTheDocument();
    // Only the allowance is missing: resume keeps the approval, so no amount is asked.
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(screen.queryByLabelText('New approved maximum (USD)')).not.toBeInTheDocument();
  });

  it('still asks for the new maximum when the pause is about the maximum', () => {
    progress(paused(HighlightPauseReason.APPROVED_CAP));

    expect(screen.getByLabelText('New approved maximum (USD)')).toBeInTheDocument();
  });

  it('keeps the wallet reason about credit only, and the cap reason about the cap', () => {
    progress(paused(HighlightPauseReason.CREDITS));

    expect(screen.getByRole('link', { name: 'Add credit' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See plans' })).not.toBeInTheDocument();
    expect(screen.queryByText(/AI allowance|AI tokens/u)).not.toBeInTheDocument();
  });

  it.each([
    [HighlightPauseReason.TOKENS, 'highlights.job.pausedTokens'],
    [HighlightPauseReason.APPROVED_CAP, 'highlights.job.pausedCap'],
    [HighlightPauseReason.CREDITS, 'highlights.job.pausedCredits'],
    [null, 'highlights.job.pausedCredits'],
  ])('maps %s to %s', (reason, key) => {
    expect(highlightPauseMessageKey(reason)).toBe(key);
  });
});

describe('the refusal on an empty day', () => {
  it('has its own message, never the generic one', () => {
    const key = highlightErrorMessageKey(HighlightErrorCode.HIGHLIGHT_DAILY_TOKENS_EXHAUSTED);
    expect(key).toBe('highlights.errors.dailyTokensExhausted');
    expect(englishT(key)).toBe(
      'Your daily AI tokens are used up. Try again after they reset, or upgrade your plan.',
    );
    expect(
      highlightRequestErrorMessage(
        { code: 'HIGHLIGHT_DAILY_TOKENS_EXHAUSTED' },
        englishT,
        'highlights.job.resumeError',
      ),
    ).toBe(englishT(key));
    // An unknown code falls back to the caller's sentence.
    expect(
      highlightRequestErrorMessage(
        { code: 'SOMETHING_ELSE' },
        englishT,
        'highlights.job.resumeError',
      ),
    ).toBe('The job could not be resumed.');
  });
});

describe('the monthly usage limit is never called tokens (REQ-QUOTA-001)', () => {
  const planUsage = englishT('chat.limits.planUsageBody');

  it('has the plan’s usage-limit message as its refusal', () => {
    const code = HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED;
    expect(highlightErrorMessageKey(code)).toBe('chat.limits.planUsageBody');
    expect(highlightRequestErrorMessage({ code }, englishT, 'highlights.job.resumeError')).toBe(
      planUsage,
    );
    expect(planUsage).not.toMatch(/token/iu);
  });

  it('says the same for the refusal a new job or a picked clip gets', () => {
    expect(
      highlightRequestErrorMessage(
        { code: 'PROVIDER_COST_BUDGET_EXCEEDED' },
        englishT,
        'highlights.errors.unknown',
      ),
    ).toBe(planUsage);
  });

  it.each([HighlightPauseReason.TOKENS, HighlightPauseReason.CREDITS])(
    'says it on a job paused on %s, with the plans and no credit offer',
    (reason) => {
      progress(
        highlightJob({ status: HighlightJobStatus.PAUSED_CREDITS, pauseReason: reason }),
        true,
      );

      expect(screen.getByText(planUsage)).toBeInTheDocument();
      expect(screen.queryByText(/daily AI tokens/u)).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute('href', ROUTES.PLAN);
      expect(screen.queryByRole('link', { name: 'Add credit' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('New approved maximum (USD)')).not.toBeInTheDocument();
    },
  );
});

// Every language has the four new sentences, with the same placeholders, translated.
const KEYS = [
  'highlights.estimate.dailyTokens',
  'highlights.job.pausedTokens',
  'highlights.job.pausedCredits',
  'highlights.job.seePlans',
  'highlights.errors.dailyTokensExhausted',
];
const text = (locale: Locale, key: string): string =>
  resolveTranslation(getDictionary(locale), key);
const placeholders = (value: string): string[] =>
  [...(value.match(/\{[a-zA-Z]+\}/gu) ?? [])].sort();

describe('the token strings in every language', () => {
  it.each(Object.values(Locale))('%s has them all, with the English placeholders', (locale) => {
    for (const key of KEYS) {
      const value = text(locale, key);
      expect([key, value.trim().length > 0, value === key]).toEqual([key, true, false]);
      expect([key, placeholders(value)]).toEqual([key, placeholders(text(Locale.EN, key))]);
    }
  });

  it('are translated, not copied from English', () => {
    for (const locale of Object.values(Locale).filter((value) => value !== Locale.EN)) {
      const copied = KEYS.filter((key) => text(locale, key) === text(Locale.EN, key));
      expect([locale, copied]).toEqual([locale, []]);
    }
  });
});
