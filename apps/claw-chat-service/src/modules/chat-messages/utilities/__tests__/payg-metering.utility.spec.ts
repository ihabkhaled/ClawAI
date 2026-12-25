import { PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { PAYG_SURFACE_BY_TOKEN_CONTEXT } from '../../constants/payg.constants';
import {
  isPaygDelegatedProvider,
  isPaygExemptProvider,
  normalizePaygProvider,
  paygSurfaceForTokenContext,
  paygUnmeteredHold,
  paygWorkflowForTokenContext,
} from '../payg-metering.utility';

describe('normalizePaygProvider', () => {
  it('rewrites the composer runtime tags to the names the meter exempts', () => {
    expect(normalizePaygProvider('local-ollama')).toBe('LOCAL');
    expect(normalizePaygProvider('local-llamacpp')).toBe('LLAMACPP');
  });

  it('keeps hosted Ollama apart from the local runtime', () => {
    expect(normalizePaygProvider('OLLAMA')).toBe('OLLAMA');
  });

  it('leaves the local tags free at the real meter and sends hosted Ollama to auth', async () => {
    const calls = vi.fn().mockRejectedValue(new Error('auth is not reachable in this test'));
    vi.stubGlobal('fetch', calls);
    try {
      const meter = new PaygMeter({ authServiceUrl: 'http://auth.test', interServiceToken: 't' });
      const reserve = (provider: string): ReturnType<PaygMeter['reserve']> =>
        meter.reserve({
          userId: 'u1',
          provider: normalizePaygProvider(provider),
          model: 'gemma3:4b',
          surface: PaygSurface.CHAT,
          requestId: 'r1',
          promptTokens: 10,
          requestedMaxOutputTokens: 100,
        });

      await expect(reserve('local-ollama')).resolves.toMatchObject({ metered: false });
      await expect(reserve('local-llamacpp')).resolves.toMatchObject({ metered: false });
      expect(calls).not.toHaveBeenCalled();
      await expect(reserve('OLLAMA')).rejects.toThrow();
      expect(calls).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('passes an unknown provider through untouched rather than treating it as free', () => {
    // The classification belongs to auth-service (ADR-082). A provider this map
    // has not heard of must reach the meter and be decided there.
    expect(normalizePaygProvider('SOME_NEW_GATEWAY')).toBe('SOME_NEW_GATEWAY');
    expect(isPaygExemptProvider('SOME_NEW_GATEWAY')).toBe(false);
  });
});

describe('isPaygExemptProvider', () => {
  it('recognises the runtimes that cost no marginal money, through their aliases', () => {
    expect(isPaygExemptProvider('local-ollama')).toBe(true);
    expect(isPaygExemptProvider('OLLAMA')).toBe(true);
    expect(isPaygExemptProvider('LLAMACPP')).toBe(true);
    expect(isPaygExemptProvider('LOCAL')).toBe(true); // ADR-128: the free speech container
  });

  it('never exempts a paid gateway', () => {
    for (const paid of ['OPENAI', 'ANTHROPIC', 'GEMINI', 'DEEPSEEK', 'GROK', 'AWS_BEDROCK']) {
      expect(isPaygExemptProvider(paid)).toBe(false);
    }
  });
});

describe('isPaygDelegatedProvider', () => {
  it('is true only for the pseudo-providers that meter themselves downstream', () => {
    expect(isPaygDelegatedProvider('IMAGE_OPENAI')).toBe(true);
    expect(isPaygDelegatedProvider('IMAGE_LOCAL')).toBe(true);
    expect(isPaygDelegatedProvider('FILE_GENERATION')).toBe(true);
    expect(isPaygDelegatedProvider('OPENAI')).toBe(false);
  });
});

describe('paygSurfaceForTokenContext', () => {
  it('maps each ledger context to the surface a billing page can explain', () => {
    expect(paygSurfaceForTokenContext(TokenLedgerContext.CHAT)).toBe(PaygSurface.CHAT);
    expect(paygSurfaceForTokenContext(TokenLedgerContext.REGENERATE)).toBe(PaygSurface.CHAT);
    expect(paygSurfaceForTokenContext(TokenLedgerContext.COMPARE)).toBe(PaygSurface.COMPARE);
    expect(paygSurfaceForTokenContext(TokenLedgerContext.JUDGE)).toBe(PaygSurface.JUDGE);
    expect(paygSurfaceForTokenContext(TokenLedgerContext.IMAGE_GENERATION)).toBe(PaygSurface.IMAGE);
    expect(paygSurfaceForTokenContext(TokenLedgerContext.FILE_GENERATION)).toBe(
      PaygSurface.FILE_GENERATION,
    );
    expect(paygSurfaceForTokenContext(TokenLedgerContext.ROUTING)).toBe(PaygSurface.ROUTING);
  });

  it('records the mode name beside the surface', () => {
    expect(paygWorkflowForTokenContext(TokenLedgerContext.BEST_OF_N)).toBe('best_of_n');
  });
});

describe('the orchestration-lab count the public site quotes', () => {
  // The frontend cannot import this NestJS module, so
  // `PRODUCT_COUNTS.orchestrationLabs` in
  // apps/claw-frontend/src/constants/product-counts.constants.ts hand-copies
  // this number instead of deriving it. This test is that constant's only
  // guard: if a `TokenLedgerContext` is added to or removed from the
  // ORCHESTRATION surface here, this count moves and the frontend constant
  // (and every `{orchestrationLabCount}` placeholder it fills) goes stale
  // until someone updates it to match.
  it('pins the number of ledger contexts billed as an advanced orchestration lab', () => {
    const orchestrationContexts = Object.values(PAYG_SURFACE_BY_TOKEN_CONTEXT).filter(
      (surface) => surface === PaygSurface.ORCHESTRATION,
    );
    expect(orchestrationContexts).toHaveLength(9);
  });
});

describe('paygUnmeteredHold', () => {
  it('still carries the ceiling, so a caller never branches on `metered`', () => {
    const hold = paygUnmeteredHold(8192);
    expect(hold.metered).toBe(false);
    expect(hold.maxOutputTokens).toBe(8192);
    expect(hold.clamped).toBe(false);
    // No reservation id means finalize and release are no-ops rather than
    // calls against a hold that was never taken.
    expect(hold.reservationId).toBeNull();
  });
});
