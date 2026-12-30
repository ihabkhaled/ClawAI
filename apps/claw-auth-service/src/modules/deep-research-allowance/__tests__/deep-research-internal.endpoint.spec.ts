// The internal routes through the real HTTP entry point: the service token is the only way in,
// and the body is validated before the allowance is asked anything.
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { vi } from 'vitest';

import { DeepResearchInternalController } from '../controllers/deep-research-internal.controller';
import { DeepResearchAllowanceService } from '../services/deep-research-allowance.service';
import { DeepResearchExtensionService } from '../services/deep-research-extension.service';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: 'test-token' }) },
}));

const ADMIT = { userId: 'user-1', requestId: 'chat:msg-1', confirmedPaid: false };
const SETTLE = { userId: 'user-1', requestId: 'chat:msg-1', settlement: 'RELEASE' };
const LINE = { key: 'BASE', usedCostMicroUsd: 1, ran: true, countedUnits: 2, doneUnits: 1 };
const MONEY = {
  userId: 'user-1',
  requestId: 'chat:msg-1',
  pricePolicyVersion: 2,
  heldCostMicroUsd: 0,
  lines: [LINE],
};
const EXTEND = {
  userId: 'user-1',
  requestId: 'chat:msg-1',
  pauseId: 'pause-1',
  approvalKey: 'pause-1',
  addMicroUsd: 2_000_000,
  expectedTotalMicroUsd: 7_000_000,
};

describe('internal/deep-research', () => {
  const extensions = {
    extend: vi.fn().mockResolvedValue({ applied: false, refusal: 'NO_CREDIT' }),
  };
  const allowance = {
    admit: vi.fn().mockResolvedValue({ outcome: 'INCLUDED' }),
    settle: vi.fn().mockResolvedValue({ applied: true }),
    snapshot: vi.fn().mockResolvedValue({ exempt: false }),
    moneyView: vi.fn().mockResolvedValue({ limitMicroUsd: 5 }),
  };
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [DeepResearchInternalController],
      providers: [
        { provide: DeepResearchAllowanceService, useValue: allowance },
        { provide: DeepResearchExtensionService, useValue: extensions },
      ],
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
    ['money', '/money', 'POST', MONEY],
    ['extend', '/extend', 'POST', EXTEND],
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
      expect(allowance.moneyView).not.toHaveBeenCalled();
      expect(extensions.extend).not.toHaveBeenCalled();
    },
  );

  it('answers a refused top-up as a decision, with 200', async () => {
    const response = await call('/extend', 'POST', EXTEND, 'Service test-token');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ applied: false, refusal: 'NO_CREDIT' });
    expect(extensions.extend).toHaveBeenCalledWith(EXTEND);
  });

  it.each([
    ['nothing to add', { addMicroUsd: 0 }],
    ['a negative amount', { addMicroUsd: -1 }],
    ['a fraction', { addMicroUsd: 0.5 }],
    ['an amount as text', { addMicroUsd: '2000000' }],
    ['a total past the safe integers', { expectedTotalMicroUsd: 1e300 }],
    ['no key', { approvalKey: '' }],
    ['a huge key', { approvalKey: 'k'.repeat(201) }],
    ['a huge pause id', { pauseId: 'p'.repeat(65) }],
    ['a limit of its own', { maxCostMicroUsd: 1 }],
  ])('refuses a top-up with %s', async (_label, over) => {
    const response = await call('/extend', 'POST', { ...EXTEND, ...over }, 'Service test-token');

    expect(response.status).toBe(400);
    expect(extensions.extend).not.toHaveBeenCalled();
  });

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

  it('passes why a job ended and what each part used', async () => {
    const body = {
      ...SETTLE,
      settlement: 'CONSUME',
      pricePolicyVersion: 2,
      cause: 'CANCELLED_BY_OWNER',
      cancelledAt: '2026-12-20T12:00:00.000Z',
      lines: [LINE],
    };
    expect((await call('/settle', 'POST', body, 'Service test-token')).status).toBe(200);
    expect(allowance.settle).toHaveBeenCalledWith(body);
  });

  it('answers the money of a job, and nothing when there is none to show', async () => {
    const answer = async (): Promise<unknown> =>
      (await call('/money', 'POST', MONEY, 'Service test-token')).json();
    expect(await answer()).toEqual({ money: { limitMicroUsd: 5 } });
    allowance.moneyView.mockResolvedValueOnce(null);
    expect(await answer()).toEqual({ money: null });
  });

  it.each([
    ['a cause of its own', { cause: 'OUR_FAULT' }],
    ['no lines', { lines: [] }],
    ['a line it does not know', { lines: [{ ...LINE, key: 'OTHER' }] }],
    ['a line that names its own charge', { lines: [{ ...LINE, chargedMicroUsd: 1 }] }],
    ['a negative cost', { lines: [{ ...LINE, usedCostMicroUsd: -1 }] }],
    ['a fraction of a unit', { lines: [{ ...LINE, doneUnits: 0.5 }] }],
    ['more lines than there are parts', { lines: Array.from({ length: 6 }, () => LINE) }],
    ['a cancel time that is no time', { cancelledAt: 'yesterday' }],
  ])('refuses a settle with %s', async (_label, over) => {
    const body = { ...SETTLE, settlement: 'CONSUME', cause: 'DELIVERED', lines: [LINE], ...over };
    expect((await call('/settle', 'POST', body, 'Service test-token')).status).toBe(400);
    expect(allowance.settle).not.toHaveBeenCalled();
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
