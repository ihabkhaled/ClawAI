import { ClawEffortProfile } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import type { ModelCapabilityClient } from '../../clients/model-capability.client';
import { PICKABLE_EFFORTS } from '../../constants/turn-effort.constants';
import { effortOptionsQuerySchema } from '../../dto/effort-options-query.dto';
import { EffortOptionsService } from '../effort-options.service';

describe('EffortOptionsService', () => {
  let values: Mock;

  const service = (enabled: boolean): EffortOptionsService =>
    new EffortOptionsService(
      { resolveEffortValues: values } as unknown as ModelCapabilityClient,
      { get: () => enabled } as never,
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
    await expect(service(true).resolve('DEEPSEEK', 'deepseek-v4-pro')).resolves.toEqual({
      enabled: true,
      levels: [ClawEffortProfile.MINIMAL, ClawEffortProfile.LOW, ClawEffortProfile.HIGH],
    });
  });

  it('refuses an unknown or oversized query field', () => {
    expect(effortOptionsQuerySchema.safeParse({ userId: 'x' }).success).toBe(false);
    expect(effortOptionsQuerySchema.safeParse({ model: 'm'.repeat(201) }).success).toBe(false);
  });
});
