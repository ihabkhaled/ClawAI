import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { describe, expect, it, vi } from 'vitest';

import { type ProviderDefinitionsRepository } from '../../repositories/provider-definitions.repository';
import { ProviderDefinitionsService } from '../provider-definitions.service';

describe('ProviderDefinitionsService blank optional fields', () => {
  const row = { id: 'd1', key: 'ACME', isActive: true, connectors: [] };
  const create = vi.fn().mockResolvedValue(row);
  const service = new ProviderDefinitionsService(
    {
      create,
      findByKey: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(row),
    } as unknown as ProviderDefinitionsRepository,
    { publish: vi.fn().mockResolvedValue(undefined) } as unknown as RabbitMQService,
  );

  it.each([
    ['', null],
    [undefined, null],
    ['/health', '/health'],
  ])('stores a health path and description given as %j as %j', async (given, stored) => {
    await service.create(
      {
        key: 'ACME',
        displayName: 'Acme',
        adapterFamily: 'OPENAI_COMPATIBLE',
        healthCheckEndpoint: given,
        description: given,
      } as never,
      { id: 'admin' } as never,
    );

    expect(create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        healthCheckEndpoint: stored,
        description: stored,
        isBuiltIn: false,
        createdBy: 'admin',
      }),
    );
  });
});
