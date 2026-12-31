import { ClawEffortProfile } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import type { ModelCapabilityClient } from '../../clients/model-capability.client';
import { PICKABLE_EFFORTS } from '../../constants/turn-effort.constants';
import { effortOptionsQuerySchema } from '../../dto/effort-options-query.dto';
import { EffortOptionsService } from '../effort-options.service';

describe('EffortOptionsService', () => {
  let values: Mock;

  const service = (enabled: boolean, lowestByDefault = true): EffortOptionsService =>
    new EffortOptionsService(
      { resolveEffortValues: values } as unknown as ModelCapabilityClient,
      {
        get: (definition: { key: string }) =>
          definition.key.includes('lowest') ? lowestByDefault : enabled,
      } as never,
    );

  beforeEach(() => {
    values = vi.fn().mockResolvedValue(['low', 'high']);
  });

  it('offers nothing while the switch is off', async () => {
    await expect(service(false).resolve('OPENAI', 'gpt-5.5')).resolves.toEqual({
      enabled: false,
      levels: [],
    });
    expect(values).not.toHaveBeenCalled();
  });

  it('offers all six levels when no single model is picked', async () => {
    await expect(service(true).resolve()).resolves.toEqual({
      enabled: true,
      levels: PICKABLE_EFFORTS,
    });
  });

  it('offers Instant plus the levels the picked model lists', async () => {
    await expect(service(true).resolve('DEEPSEEK', 'deepseek-v4-pro')).resolves.toMatchObject({
      enabled: true,
      levels: [ClawEffortProfile.MINIMAL, ClawEffortProfile.LOW, ClawEffortProfile.HIGH],
    });
  });

  // The level the menu ticks must be the level that is sent and billed (QA B1, 2026-12-31).
  it.each([
    ['none,low,medium', 'HIGH', 'MEDIUM'],
    ['low,medium,high', 'MAX', 'HIGH'],
    ['low,medium,high', null, 'LOW'],
    ['low,medium,high', 'MINIMAL', 'LOW'],
    ['medium,high,xhigh', null, 'MEDIUM'],
    ['none,low', null, 'MINIMAL'],
  ])('a model with %s and the pick %s gets %s', async (listed, pick, sent) => {
    values.mockResolvedValue(listed.split(','));
    const options = await service(true).resolve('OPENAI', 'm');
    const level =
      pick === null ? options.defaultLevel : options.applied?.[pick as ClawEffortProfile];
    expect(level).toBe(ClawEffortProfile[sent as keyof typeof ClawEffortProfile]);
  });

  it('says no default is sent while lowest-by-default is off', async () => {
    const options = await service(true, false).resolve('OPENAI', 'm');
    expect(options.defaultLevel).toBeNull();
  });

  it('refuses an unknown or oversized query field', () => {
    expect(effortOptionsQuerySchema.safeParse({ userId: 'x' }).success).toBe(false);
    expect(effortOptionsQuerySchema.safeParse({ model: 'm'.repeat(201) }).success).toBe(false);
  });
});
