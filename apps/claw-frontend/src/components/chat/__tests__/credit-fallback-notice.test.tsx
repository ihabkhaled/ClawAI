import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CreditFallbackNotice } from '@/components/chat/credit-fallback-notice';
import { CreditFallbackMode, CreditFallbackReason } from '@/enums';
import { en } from '@/lib/i18n/locales/en';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import type { CreditFallbackInfo } from '@/types';
import { readCreditFallback } from '@/utilities/picked-model-fallback.utility';

const t = (key: string, params?: Record<string, string | number>): string =>
  resolveTranslation(en, key, params);

const info = (reason: CreditFallbackReason): CreditFallbackInfo => ({
  originalProvider: 'OPENAI',
  originalModel: 'GPT 4.1 nano',
  reason,
});

describe('CreditFallbackNotice', () => {
  it.each([
    [
      CreditFallbackReason.CreditExhausted,
      'Your connector credit is used up, so GLM 5.2 answered instead.',
    ],
    [
      CreditFallbackReason.FreeAllowanceExhausted,
      'You have used all your free credit-model requests this month',
    ],
    [
      CreditFallbackReason.PromptTooExpensive,
      'GPT 4.1 nano costs more than the credit you have left',
    ],
  ] as const)('says why for %s and that no credit was used', (reason, expected) => {
    render(<CreditFallbackNotice info={info(reason)} answeredModel="GLM 5.2" t={t} />);

    const notice = screen.getByTestId('credit-fallback-notice');
    expect(notice).toHaveTextContent(expected);
    expect(notice).toHaveTextContent('No credit was used.');
    expect(notice).toHaveTextContent('Add credit or upgrade your plan to use GPT 4.1 nano again.');
  });
});

describe('CreditFallbackNotice: the AUTO credit guard (2026-12-12)', () => {
  const guard = (
    reason: CreditFallbackReason,
    mode?: CreditFallbackInfo['mode'],
  ): CreditFallbackInfo => ({ ...info(reason), ...(mode === undefined ? {} : { mode }) });

  it('Ask: says the paid model was skipped, that no credit was used, and links the setting', () => {
    render(
      <CreditFallbackNotice
        info={guard(CreditFallbackReason.WouldSpendCredit, CreditFallbackMode.Ask)}
        answeredModel="GLM 5.2"
        t={t}
      />,
    );
    const notice = screen.getByTestId('credit-fallback-notice');
    expect(notice).toHaveTextContent('GPT 4.1 nano was skipped because it would use your credit');
    expect(notice).toHaveTextContent('GLM 5.2 answered instead. No credit was used.');
    expect(screen.getByTestId('credit-fallback-settings-link')).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(notice).not.toHaveTextContent('Add credit or upgrade');
  });

  it('Auto-free: the small notice, no link', () => {
    render(
      <CreditFallbackNotice
        info={guard(CreditFallbackReason.WouldSpendCredit, CreditFallbackMode.Fallback)}
        answeredModel="GLM 5.2"
        t={t}
      />,
    );
    expect(screen.getByTestId('credit-fallback-notice')).toHaveTextContent(
      'GPT 4.1 nano would have used your credit, so GLM 5.2 answered instead. No credit was used.',
    );
    expect(screen.queryByTestId('credit-fallback-settings-link')).toBeNull();
  });

  it('says so when a paid answer used credit because no free model could answer', () => {
    render(
      <CreditFallbackNotice
        info={guard(CreditFallbackReason.CreditUsedNoIncludedModel, CreditFallbackMode.Ask)}
        answeredModel="GPT 4.1"
        t={t}
      />,
    );
    const notice = screen.getByTestId('credit-fallback-notice');
    expect(notice).toHaveTextContent('GPT 4.1 used some of your credit');
    expect(screen.getByTestId('credit-fallback-settings-link')).toBeInTheDocument();
  });
});

describe('readCreditFallback', () => {
  it('reads the guard notice with its mode and drops an unknown mode', () => {
    const stored = (mode: string) => ({
      creditFallback: {
        originalProvider: 'OPENAI',
        originalModel: 'gpt-4.1',
        reason: 'WOULD_SPEND_CREDIT',
        mode,
      },
    });
    expect(readCreditFallback(stored('ASK'))?.mode).toBe('ASK');
    expect(readCreditFallback(stored('FALLBACK'))?.mode).toBe('FALLBACK');
    expect(readCreditFallback(stored('STOP'))?.mode).toBeUndefined();
  });

  it('reads a stored notice', () => {
    expect(
      readCreditFallback({
        creditFallback: {
          originalProvider: 'OPENAI',
          originalModel: 'gpt-4.1-nano',
          reason: 'CREDIT_EXHAUSTED',
        },
      }),
    ).toEqual({
      originalProvider: 'OPENAI',
      originalModel: 'gpt-4.1-nano',
      reason: 'CREDIT_EXHAUSTED',
    });
  });

  it.each([
    [null],
    [{}],
    [{ creditFallback: 'x' }],
    [{ creditFallback: { originalProvider: 'OPENAI', originalModel: 'm', reason: 'NOPE' } }],
    [{ creditFallback: { originalProvider: '', originalModel: 'm', reason: 'CREDIT_EXHAUSTED' } }],
  ])('ignores malformed metadata %#', (metadata) => {
    expect(readCreditFallback(metadata as Record<string, unknown> | null)).toBeNull();
  });
});
