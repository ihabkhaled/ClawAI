// The three internal routes through the real HTTP entry point: the service token is the only way in,
// and the body is validated before the allowance is asked anything.
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';

import { DeepResearchInternalController } from '../controllers/deep-research-internal.controller';
import { DeepResearchAllowanceService } from '../services/deep-research-allowance.service';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'test-token' }) },
}));

const ADMIT = { userId: 'user-1', requestId: 'chat:msg-1', confirmedPaid: false };
const SETTLE = { userId: 'user-1', requestId: 'chat:msg-1', settlement: 'RELEASE' };

describe('internal/deep-research', () => {
  const allowance = {
    admit: vi.fn().mockResolvedValue({ outcome: 'INCLUDED' }),
    settle: vi.fn().mockResolvedValue({ applied: true }),
    snapshot: vi.fn().mockResolvedValue({ exempt: false }),
  };
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [DeepResearchInternalController],
      providers: [{ provide: DeepResearchAllowanceService, useValue: allowance }],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = `${await app.getUrl()}/internal/deep-research`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const call = (path: string, method: string, body: unknown, authorization?: string) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authorization ? { Authorization: authorization } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  it.each([
    ['admit', '/admit', 'POST', ADMIT],
    ['settle', '/settle', 'POST', SETTLE],
    ['allowance', '/allowance/user-1', 'GET', undefined],
  ])(
    'refuses %s without the service token, with a user token or with a wrong one',
    async (_n, path, method, body) => {
      for (const authorization of [undefined, 'Bearer test-token', 'Service wrong']) {
        const response = await call(path, method, body, authorization);
        expect(response.status).toBe(401);
      }
      expect(allowance.admit).not.toHaveBeenCalled();
      expect(allowance.settle).not.toHaveBeenCalled();
      expect(allowance.snapshot).not.toHaveBeenCalled();
    },
  );

  it('admits through the service for a service caller', async () => {
    const response = await call('/admit', 'POST', ADMIT, 'Service test-token');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'INCLUDED' });
    expect(allowance.admit).toHaveBeenCalledWith(ADMIT);
  });

  it('settles and reads the allowance for a service caller', async () => {
    expect((await call('/settle', 'POST', SETTLE, 'Service test-token')).status).toBe(200);
    expect(allowance.settle).toHaveBeenCalledWith(SETTLE);
    expect((await call('/allowance/user-1', 'GET', undefined, 'Service test-token')).status).toBe(
      200,
    );
    expect(allowance.snapshot).toHaveBeenCalledWith('user-1');
  });

  it.each([
    ['no user', { ...ADMIT, userId: '' }],
    ['no request id', { ...ADMIT, requestId: '' }],
    ['a huge request id', { ...ADMIT, requestId: 'r'.repeat(201) }],
    ['confirmedPaid as a string', { ...ADMIT, confirmedPaid: 'true' }],
    ['a missing confirmedPaid', { userId: 'u', requestId: 'r' }],
    ['an unknown field (a client-chosen price)', { ...ADMIT, priceMicroUsd: 1 }],
  ])('refuses an admit with %s', async (_label, body) => {
    const response = await call('/admit', 'POST', body, 'Service test-token');

    expect(response.status).toBe(400);
    expect(allowance.admit).not.toHaveBeenCalled();
  });

  it.each([
    ['a negative budget', { ...ADMIT, budgetMicroUsd: -1 }],
    ['a zero budget', { ...ADMIT, budgetMicroUsd: 0 }],
    ['a fractional budget', { ...ADMIT, budgetMicroUsd: 1.5 }],
    ['a budget as text', { ...ADMIT, budgetMicroUsd: '5000000' }],
    ['a budget past the safe integers', { ...ADMIT, budgetMicroUsd: 1e300 }],
    ['a null budget', { ...ADMIT, budgetMicroUsd: null }],
  ])('refuses an admit with %s before the allowance is asked anything', async (_label, body) => {
    const response = await call('/admit', 'POST', body, 'Service test-token');

    expect(response.status).toBe(400);
    expect(allowance.admit).not.toHaveBeenCalled();
  });

  it("passes a well-formed budget to the allowance (the range is the registry's to judge)", async () => {
    const body = { ...ADMIT, confirmedPaid: true, budgetMicroUsd: 5_000_000 };

    expect((await call('/admit', 'POST', body, 'Service test-token')).status).toBe(200);
    expect(allowance.admit).toHaveBeenCalledWith(body);
  });

  it.each([
    ['a negative spend', { ...SETTLE, settlement: 'CONSUME', spentMicroUsd: -1 }],
    ['a fractional spend', { ...SETTLE, settlement: 'CONSUME', spentMicroUsd: 0.5 }],
    ['a spend as text', { ...SETTLE, settlement: 'CONSUME', spentMicroUsd: '10' }],
    ['a spend past the safe integers', { ...SETTLE, settlement: 'CONSUME', spentMicroUsd: 1e300 }],
  ])('refuses a settle with %s', async (_label, body) => {
    const response = await call('/settle', 'POST', body, 'Service test-token');

    expect(response.status).toBe(400);
    expect(allowance.settle).not.toHaveBeenCalled();
  });

  it('passes the spend of a finished job to the settlement', async () => {
    const body = { ...SETTLE, settlement: 'CONSUME', spentMicroUsd: 1_250_000 };

    expect((await call('/settle', 'POST', body, 'Service test-token')).status).toBe(200);
    expect(allowance.settle).toHaveBeenCalledWith(body);
  });

  it.each([
    ['an unknown settlement', { ...SETTLE, settlement: 'REFUND' }],
    ['no settlement', { userId: 'u', requestId: 'r' }],
  ])('refuses a settle with %s', async (_label, body) => {
    const response = await call('/settle', 'POST', body, 'Service test-token');

    expect(response.status).toBe(400);
    expect(allowance.settle).not.toHaveBeenCalled();
  });
});
