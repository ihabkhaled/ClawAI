import { HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import {
  highlightPlatformPickFailure,
  highlightRejectionResult,
  highlightStatusOutcome,
  highlightUnknownResult,
} from '../utilities/highlight-call-failure.utility';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
  },
}));

// ADR-255: only a failure that is the PICK's own (its provider, its model, an unusable reply) may
// swap the model. Everything that is the user's, the plan's, the meter's or an outage of ours may
// not: another model would meet the same thing, and the real reason must stay visible.

describe('which failures say that the pick itself failed', () => {
  it.each([
    ['CLOUD_PROVIDER_UNAVAILABLE', 400],
    ['CLOUD_PROVIDER_REQUEST_FAILED', 400],
    ['CLOUD_PROVIDER_ERROR', 502],
    ['PROVIDER_CREDIT_EXHAUSTED', 503],
    ['MODEL_IDLE_TIMEOUT', 504],
  ])('a billed pick answered %s (%i): the pick failed', (code, status) => {
    const outcome = highlightStatusOutcome(status, code);
    const result =
      outcome.kind === HighlightChatOutcomeKind.REJECTED
        ? highlightRejectionResult(outcome.status, outcome.code)
        : highlightUnknownResult(outcome);

    expect(result).toMatchObject({ kind: HighlightModelResultKind.TRANSIENT, pickFault: code });
  });

  it.each([
    ['a plan refusal', 403, 'MODEL_NOT_ALLOWED_FOR_PLAN'],
    ['the user’s balance', 402, 'PAYG_CREDIT_EXHAUSTED'],
    ['the user’s token quota', 429, 'QUOTA_DAILY_EXCEEDED'],
    ['our meter', 402, 'PAYG_PRICING_UNAVAILABLE'],
    ['a refused request', 400, 'VALIDATION_FAILED'],
    ['an unnamed chat error', 500, null],
  ])('%s never says the pick failed', (_label, status, code) => {
    const outcome = highlightStatusOutcome(status, code);
    const result =
      outcome.kind === HighlightChatOutcomeKind.REJECTED
        ? highlightRejectionResult(outcome.status, outcome.code)
        : highlightUnknownResult(outcome);

    expect(result).not.toHaveProperty('pickFault');
  });

  it('a platform-paid pick: its own refusals and provider failures say so, plan ones do not', () => {
    const rejected = (code: string) => highlightStatusOutcome(404, code);

    expect(highlightPlatformPickFailure(rejected('PROVIDER_MODEL_UNAVAILABLE'))).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
      pickFault: 'PROVIDER_MODEL_UNAVAILABLE',
    });
    expect(
      highlightPlatformPickFailure(highlightStatusOutcome(502, 'CLOUD_PROVIDER_ERROR')),
    ).toEqual({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
      pickFault: 'CLOUD_PROVIDER_ERROR',
    });
    expect(highlightPlatformPickFailure(rejected('HIGHLIGHT_MODEL_NOT_ALLOWED'))).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED,
    });
  });

  it('an unknown outcome keeps chat’s code only when it has one', () => {
    expect(highlightStatusOutcome(500, null)).toEqual({ kind: HighlightChatOutcomeKind.UNKNOWN });
    expect(highlightStatusOutcome(502, 'CLOUD_PROVIDER_ERROR')).toEqual({
      kind: HighlightChatOutcomeKind.UNKNOWN,
      code: 'CLOUD_PROVIDER_ERROR',
    });
  });
});

describe('a 402 that more credit cannot fix', () => {
  it('a plan call-limit refusal is a refusal, never a "needs credit" pause', () => {
    expect(highlightRejectionResult(402, 'PLAN_CALL_LIMIT_EXCEEDED')).toEqual({
      kind: HighlightModelResultKind.REFUSED,
      errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED,
    });
  });

  it('an empty balance still pauses the job for credit', () => {
    expect(highlightRejectionResult(402, 'PAYG_CREDIT_EXHAUSTED')).toMatchObject({
      kind: HighlightModelResultKind.PAUSED,
    });
  });
});

describe('the catalog of models that may stand in', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('keeps exposed chat models only, drops media models and DOWN connectors’ state', async () => {
    vi.resetModules();
    vi.doMock('@claw/shared-utilities', async (importOriginal) => {
      const original = (await importOriginal()) as Record<string, unknown>;
      return {
        ...original,
        httpRequest: async ({ url }: { url: string }) => ({
          ok: true,
          data: url.endsWith('health-snapshot')
            ? {
                connectors: [
                  { provider: 'down', status: 'DOWN' },
                  { provider: 'Q', status: 'HEALTHY' },
                ],
              }
            : {
                models: [
                  {
                    provider: 'Q',
                    modelKey: 'chat',
                    exposure: 'EXPOSED',
                    kind: 'CHAT',
                    modalitiesIn: ['TEXT', 'IMAGE_INPUT'],
                    inputCostPerMTokMicroUsd: 5,
                    outputCostPerMTokMicroUsd: 7,
                  },
                  { provider: 'Q', modelKey: 'hidden', exposure: 'UNEXPOSED', kind: 'CHAT' },
                  { provider: 'Q', modelKey: 'embed', exposure: 'EXPOSED', kind: 'EMBEDDING' },
                  {
                    provider: 'Q',
                    modelKey: 'draw',
                    exposure: 'EXPOSED',
                    kind: 'CHAT',
                    mediaKind: 'IMAGE',
                  },
                  { provider: 'Q', modelKey: 'unpriced', exposure: 'EXPOSED', kind: 'CHAT' },
                ],
              },
        }),
      };
    });
    const { HighlightModelCatalogClient: Client } =
      await import('../clients/highlight-model-catalog.client');

    const catalog = await new Client().fallbackCatalog();

    expect(catalog?.models).toEqual([
      { provider: 'Q', model: 'chat', supportsVision: true, inputMicroUsd: 5, outputMicroUsd: 7 },
      {
        provider: 'Q',
        model: 'unpriced',
        supportsVision: false,
        inputMicroUsd: null,
        outputMicroUsd: null,
      },
    ]);
    expect([...(catalog?.downProviders ?? [])]).toEqual(['DOWN']);
    vi.doUnmock('@claw/shared-utilities');
  });
});

describe('chat refuses a pick at the monthly usage limit (REQ-QUOTA-001)', () => {
  it('pauses on the plan allowance, never retried until the job fails', () => {
    expect(highlightRejectionResult(429, 'PROVIDER_COST_BUDGET_EXCEEDED')).toEqual({
      kind: HighlightModelResultKind.PAUSED,
      reason: HighlightPauseReason.TOKENS,
    });
  });
});
