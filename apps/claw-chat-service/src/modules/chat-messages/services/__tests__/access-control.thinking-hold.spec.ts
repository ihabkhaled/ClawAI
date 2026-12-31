import type { PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';
import { vi } from 'vitest';

import { AccessControlService } from '../access-control.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ AUTH_SERVICE_URL: 'http://auth:4001', INTER_SERVICE_AUTH_TOKEN: 't' }),
  },
}));

// ADR-357: xAI's output limit does not count reasoning, so the hold carries room for it.
describe('AccessControlService.reserveCredit: room for thinking outside the output limit', () => {
  const hold = (maxOutputTokens: number, clamped: boolean) => ({
    metered: true,
    maxOutputTokens,
    clamped,
    reservationId: 'r',
    heldMicroUsd: 1,
    availableAfterMicroUsd: 0,
    reason: null,
  });
  const call = (overrides: Record<string, unknown> = {}) => ({
    userId: 'u',
    requestId: 'q',
    provider: 'GROK',
    model: 'grok-4.3',
    surface: PaygSurface.CHAT,
    workflow: 'chat',
    promptTokens: 10,
    cachedPromptTokens: 0,
    requestedMaxOutputTokens: 1_000,
    ...overrides,
  });
  const reserving = (granted: number, clamped = false) => {
    const reserve = vi.fn().mockResolvedValue(hold(granted, clamped));
    return { reserve, service: new AccessControlService({ reserve } as unknown as PaygMeter) };
  };

  it('holds the room and still lets the answer be only as long as was asked', async () => {
    const { reserve, service } = reserving(9_192);

    const result = await service.reserveCredit(call());

    expect(reserve).toHaveBeenCalledWith(
      expect.objectContaining({ requestedMaxOutputTokens: 9_192 }),
    );
    expect(result).toMatchObject({ maxOutputTokens: 1_000, clamped: false });
  });

  it('is not a shortened answer when the balance cut only the room', async () => {
    const { service } = reserving(4_000, true);

    expect(await service.reserveCredit(call())).toMatchObject({
      maxOutputTokens: 1_000,
      clamped: false,
    });
  });

  it('is a shortened answer when the balance cut the answer', async () => {
    const { service } = reserving(600, true);

    expect(await service.reserveCredit(call())).toMatchObject({
      maxOutputTokens: 600,
      clamped: true,
    });
  });

  it.each([
    ['another provider', { provider: 'OPENAI', model: 'gpt-5.5' }],
    ['a model that does not reason', { model: 'grok-4-fast-non-reasoning' }],
    ['a call with no text output', { requestedMaxOutputTokens: 0 }],
  ])('leaves %s as it was', async (_label, overrides) => {
    const { reserve, service } = reserving(1_000);
    const input = call(overrides);

    await service.reserveCredit(input);

    expect(reserve).toHaveBeenCalledWith(input);
  });
});
