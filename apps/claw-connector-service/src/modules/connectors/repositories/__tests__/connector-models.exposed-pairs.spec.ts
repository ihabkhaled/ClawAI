import { vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { ConnectorModelsRepository } from '../connector-models.repository';

// A whole catalog is asked at once (Highlight Studio's judge list, a plan with many models). One
// condition per pair made PostgreSQL slower than the callers wait, so the list did not load.
describe('findExposedPairs', () => {
  const findMany = vi.fn();
  const repository = new ConnectorModelsRepository(prismaDouble({ connectorModel: { findMany } }));

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
  });

  it('asks one condition per provider, however many models there are', async () => {
    const pairs = Array.from({ length: 400 }, (_, index) => [
      { provider: 'custom-gateway', model: `vendor/model-${String(index)}` },
      { provider: 'OPENAI', model: `gpt-${String(index)}` },
    ]).flat();

    await repository.findExposedPairs(pairs);

    expect(findMany).toHaveBeenCalledTimes(1);
    const asked = (provider: string): string[] =>
      pairs.filter((pair) => pair.provider === provider).map((pair) => pair.model);
    expect(findMany.mock.calls[0]?.[0].where.OR).toEqual([
      {
        modelKey: { in: asked('custom-gateway') },
        connector: { providerDefinition: { key: 'custom-gateway', isActive: true } },
      },
      { modelKey: { in: asked('OPENAI') }, provider: 'OPENAI' },
    ]);
  });

  it('never lets a model of one provider pass for another, and asks a repeated pair once', async () => {
    await repository.findExposedPairs([
      { provider: 'OPENAI', model: 'a' },
      { provider: 'ANTHROPIC', model: 'b' },
      { provider: 'OPENAI', model: 'a' },
    ]);

    expect(findMany.mock.calls[0]?.[0].where).toMatchObject({
      OR: [
        { provider: 'OPENAI', modelKey: { in: ['a'] } },
        { provider: 'ANTHROPIC', modelKey: { in: ['b'] } },
      ],
      exposure: 'EXPOSED',
      lifecycle: 'ACTIVE',
      connector: { isEnabled: true },
    });
  });
});
