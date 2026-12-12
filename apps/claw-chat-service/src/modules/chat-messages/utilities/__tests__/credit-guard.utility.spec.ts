import { HttpStatus } from '@nestjs/common';

import {
  creditGuardRefusal,
  creditGuardSkipRecord,
  creditGuardVerdict,
  creditSpentLastNotice,
  hasIncludedCandidateAfter,
  isCreditSpendingProvider,
  toCreditGuardMode,
  wouldSpendPurchasedCredit,
} from '../credit-guard.utility';
import type { CreditGuardFacts } from '../../types/credit-fallback.types';

// The ceiling travels in the entitlements wallet (ADR-296); the figure here is a test fixture, not a default.
const CEILING = 200_000;
const EMPTY_ALLOWANCE = {
  grantAvailableMicroUsd: 0,
  purchasedMicroUsd: 1_000_000,
  turnCeilingMicroUsd: CEILING,
};
const FULL_ALLOWANCE = {
  grantAvailableMicroUsd: 5_000_000,
  purchasedMicroUsd: 1_000_000,
  turnCeilingMicroUsd: CEILING,
};
const CHAIN = [{ provider: 'OPENAI' }, { provider: 'ANTHROPIC' }, { provider: 'OLLAMA' }];

const facts = (mode: CreditGuardFacts['mode'], wallet: CreditGuardFacts['wallet']) => ({
  mode,
  wallet,
});

describe('isCreditSpendingProvider', () => {
  it.each(['OPENAI', 'gemini', 'ANTHROPIC', 'GROQ'])('%s spends credit', (provider) => {
    expect(isCreditSpendingProvider(provider)).toBe(true);
  });
  it.each(['OLLAMA', 'LLAMACPP', 'LOCAL', 'local-ollama', 'CUSTOM_OPENAI_COMPATIBLE', 'NOPE'])(
    '%s does not (included, or not known to cost money)',
    (provider) => {
      expect(isCreditSpendingProvider(provider)).toBe(false);
    },
  );
});

describe('wouldSpendPurchasedCredit', () => {
  it('is true when purchased credit exists and the allowance cannot cover a turn', () => {
    expect(wouldSpendPurchasedCredit(EMPTY_ALLOWANCE)).toBe(true);
    expect(
      wouldSpendPurchasedCredit({
        grantAvailableMicroUsd: CEILING - 1,
        purchasedMicroUsd: 1,
        turnCeilingMicroUsd: CEILING,
      }),
    ).toBe(true);
  });
  it('is false when the allowance covers the turn (allowance first)', () => {
    expect(wouldSpendPurchasedCredit(FULL_ALLOWANCE)).toBe(false);
    expect(
      wouldSpendPurchasedCredit({
        grantAvailableMicroUsd: CEILING,
        purchasedMicroUsd: 1_000_000,
        turnCeilingMicroUsd: CEILING,
      }),
    ).toBe(false);
  });
  it('follows the ceiling it is sent: a higher ceiling guards an allowance a lower one covers', () => {
    const wallet = { grantAvailableMicroUsd: 300_000, purchasedMicroUsd: 1 };
    expect(wouldSpendPurchasedCredit({ ...wallet, turnCeilingMicroUsd: 300_000 })).toBe(false);
    expect(wouldSpendPurchasedCredit({ ...wallet, turnCeilingMicroUsd: 300_001 })).toBe(true);
  });
  it('is false when there is no purchased credit to spend, or no figures', () => {
    expect(wouldSpendPurchasedCredit({ grantAvailableMicroUsd: 0, purchasedMicroUsd: 0 })).toBe(
      false,
    );
    expect(wouldSpendPurchasedCredit(null)).toBe(false);
  });
  // No ceiling the guard can trust = no guard (the same as a null wallet); it never clamps or guesses.
  it.each([
    ['absent', undefined],
    ['zero', 0],
    ['negative', -1],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['non-integer', 150_000.5],
    ['beyond a safe integer', Number.MAX_SAFE_INTEGER + 1],
    ['a string', '200000'],
    ['null', null],
  ])('does not fire when the ceiling is %s', (_label, ceiling) => {
    const wallet = {
      grantAvailableMicroUsd: 0,
      purchasedMicroUsd: 1_000_000,
      turnCeilingMicroUsd: ceiling,
    } as unknown as CreditGuardFacts['wallet'];
    expect(wouldSpendPurchasedCredit(wallet)).toBe(false);
    expect(
      creditGuardVerdict({
        facts: { mode: 'STOP', wallet },
        candidates: CHAIN,
        index: 0,
        released: false,
      }),
    ).toBe('RUN');
  });
});

describe('toCreditGuardMode', () => {
  it('keeps ASK and STOP and reads everything else as today FALLBACK', () => {
    expect(toCreditGuardMode('ASK')).toBe('ASK');
    expect(toCreditGuardMode('STOP')).toBe('STOP');
    expect(toCreditGuardMode('FALLBACK')).toBe('FALLBACK');
    expect(toCreditGuardMode(undefined)).toBe('FALLBACK');
    expect(toCreditGuardMode('whatever')).toBe('FALLBACK');
  });
});

describe('hasIncludedCandidateAfter', () => {
  it('sees an included candidate later in the chain only', () => {
    expect(hasIncludedCandidateAfter(CHAIN, 0)).toBe(true);
    expect(hasIncludedCandidateAfter(CHAIN, 2)).toBe(false);
    expect(hasIncludedCandidateAfter(CHAIN.slice(0, 2), 0)).toBe(false);
  });
});

describe('creditGuardVerdict', () => {
  const run = (f: CreditGuardFacts, index: number, released = false, chain = CHAIN) =>
    creditGuardVerdict({ facts: f, candidates: chain, index, released });

  it.each(['ASK', 'FALLBACK'] as const)('%s: SKIP a paid model that would spend credit', (mode) => {
    expect(run(facts(mode, EMPTY_ALLOWANCE), 0)).toBe('SKIP');
    expect(run(facts(mode, EMPTY_ALLOWANCE), 1)).toBe('SKIP');
  });

  it('STOP: REFUSE a paid model that would spend credit', () => {
    expect(run(facts('STOP', EMPTY_ALLOWANCE), 0)).toBe('REFUSE');
  });

  it.each(['ASK', 'FALLBACK', 'STOP'] as const)(
    '%s: RUN when the plan allowance covers the turn',
    (mode) => {
      expect(run(facts(mode, FULL_ALLOWANCE), 0)).toBe('RUN');
    },
  );

  it.each(['ASK', 'FALLBACK', 'STOP'] as const)('%s: RUN an included model', (mode) => {
    expect(run(facts(mode, EMPTY_ALLOWANCE), 2)).toBe('RUN');
  });

  it('RUN when no included model is left to answer (credit last), except STOP', () => {
    const paidOnly = [{ provider: 'OPENAI' }, { provider: 'GEMINI' }];
    expect(run(facts('ASK', EMPTY_ALLOWANCE), 0, false, paidOnly)).toBe('RUN');
    expect(run(facts('STOP', EMPTY_ALLOWANCE), 0, false, paidOnly)).toBe('REFUSE');
  });

  it('RUN on the last pass for ASK and FALLBACK', () => {
    expect(run(facts('ASK', EMPTY_ALLOWANCE), 0, true)).toBe('RUN');
  });

  it('RUN with no wallet figures', () => {
    expect(run(facts('ASK', null), 0)).toBe('RUN');
  });
});

describe('notices and refusal', () => {
  it('words the skip by the setting: ASK carries the link mode, FALLBACK the small notice', () => {
    const candidate = { provider: 'OPENAI', model: 'gpt-4.1' };
    expect(creditGuardSkipRecord(candidate, 'ASK')).toEqual({
      originalProvider: 'OPENAI',
      originalModel: 'gpt-4.1',
      reason: 'WOULD_SPEND_CREDIT',
      mode: 'ASK',
    });
    expect(creditGuardSkipRecord(candidate, 'FALLBACK').mode).toBe('FALLBACK');
  });

  it('says so when a paid answer spent credit because nothing included answered', () => {
    expect(creditSpentLastNotice({ provider: 'OPENAI', model: 'gpt-4.1' }, 'ASK').reason).toBe(
      'CREDIT_USED_NO_INCLUDED_MODEL',
    );
  });

  it('STOP ends with the upgrade notice, 402', () => {
    const refusal = creditGuardRefusal();
    expect(refusal.getStatus()).toBe(HttpStatus.PAYMENT_REQUIRED);
    expect(refusal.code).toBe('PAYG_CREDIT_EXHAUSTED');
  });
});
