import { httpRequest } from '@claw/shared-utilities';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type BusinessException } from '../../../common/errors/business.exception';
import { DeepWriterPreflightClient } from '../clients/deep-writer-preflight.client';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';

vi.mock('@claw/shared-utilities', () => ({
  httpRequest: vi.fn(),
  declaredHost: vi.fn(() => new Set(['chat:4002'])),
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CHAT_SERVICE_URL: 'https://chat:4002',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(40),
    }),
  },
}));

const http = vi.mocked(httpRequest);
const MODEL = { provider: 'GEMINI', model: 'gemini-2.5-flash' };

async function failure(call: Promise<void>): Promise<BusinessException> {
  try {
    await call;
  } catch (error) {
    return error as BusinessException;
  }
  throw new Error('expected a refusal');
}

describe('the report preflight of a page start', () => {
  let client: DeepWriterPreflightClient;

  beforeEach(() => {
    http.mockReset();
    client = new DeepWriterPreflightClient(new DeepAdmissionLimitsService());
  });

  it('asks chat-service with the service token and the chosen model, and lets a yes through', async () => {
    http.mockResolvedValue({ ok: true, status: 200, data: { fits: true } } as never);

    await expect(client.assertCanWrite('u1', MODEL)).resolves.toBeUndefined();

    expect(http).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://chat:4002/api/v1/internal/chat/deep-research/preflight',
        body: { userId: 'u1', provider: 'GEMINI', model: 'gemini-2.5-flash' },
        headers: { Authorization: `Service ${'t'.repeat(40)}` },
      }),
    );
  });

  it('passes the allowance refusal on with its own code, key and numbers', async () => {
    http.mockResolvedValue({
      ok: false,
      status: 429,
      data: {
        code: 'DEEP_RESEARCH_ALLOWANCE_TOO_SMALL',
        messageKey: 'deepResearch.allowanceTooSmall',
        details: { estimatedTokens: 30_000, remainingTokens: 0 },
      },
    } as never);

    const error = await failure(client.assertCanWrite('u1', MODEL));

    expect(error.getStatus()).toBe(429);
    expect(error.code).toBe('DEEP_RESEARCH_ALLOWANCE_TOO_SMALL');
    expect(error.messageKey).toBe('deepResearch.allowanceTooSmall');
    expect(error.details).toEqual({ estimatedTokens: 30_000, remainingTokens: 0 });
  });

  it('passes the used-up writer allowance on with its own code and key', async () => {
    http.mockResolvedValue({
      ok: false,
      status: 429,
      data: {
        code: 'DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED',
        messageKey: 'deepResearch.writerAllowanceExhausted',
        details: { reason: 'PAYG_FREE_ALLOWANCE_EXHAUSTED' },
      },
    } as never);

    const error = await failure(client.assertCanWrite('u1', MODEL));

    expect(error.getStatus()).toBe(429);
    expect(error.code).toBe('DEEP_RESEARCH_WRITER_ALLOWANCE_EXHAUSTED');
    expect(error.messageKey).toBe('deepResearch.writerAllowanceExhausted');
  });

  it('never reads no answer, or a server error, as a yes', async () => {
    http.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    expect((await failure(client.assertCanWrite('u1', MODEL))).getStatus()).toBe(503);

    http.mockResolvedValueOnce({ ok: false, status: 500, data: {} } as never);
    expect((await failure(client.assertCanWrite('u1', MODEL))).getStatus()).toBe(503);
  });
});
