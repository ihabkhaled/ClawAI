import { type Mock, vi } from 'vitest';

import { PERMISSIONS_KEY } from '../../../../app/decorators/permissions.decorator';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AdminObservabilityController } from '../../controllers/admin-observability.controller';
import { AdminUsageAnalyticsRepository } from '../../repositories/admin-usage-analytics.repository';
import { toClientLines } from '../../utilities/client-split.utility';

/** "How much of this came from the coding agent" on the admin usage pages. */
describe('admin usage split by client', () => {
  const row = (client: string | null, requests: number, input: bigint, output: bigint) => ({
    client_kind: client,
    requests,
    input_tokens: input,
    output_tokens: output,
    weighted_tokens: input + output,
    cost_micro_usd: String(requests * 10),
  });

  it('maps every ledger client, folding rows with none into UNKNOWN, busiest first', () => {
    const lines = toClientLines([
      row('WEB', 2, 100n, 50n),
      row(null, 5, 10n, 5n),
      row('CLI', 9, 300n, 60n),
    ]);

    expect(lines).toEqual([
      {
        client: 'CLI',
        requests: 9,
        inputTokens: 300,
        outputTokens: 60,
        weightedTokens: 360,
        costMicroUsd: '90',
      },
      {
        client: 'UNKNOWN',
        requests: 5,
        inputTokens: 10,
        outputTokens: 5,
        weightedTokens: 15,
        costMicroUsd: '50',
      },
      {
        client: 'WEB',
        requests: 2,
        inputTokens: 100,
        outputTokens: 50,
        weightedTokens: 150,
        costMicroUsd: '20',
      },
    ]);
  });

  it('adds a stored UNKNOWN and a missing client into one line', () => {
    const lines = toClientLines([row('UNKNOWN', 1, 1n, 1n), row(null, 2, 2n, 2n)]);

    expect(lines).toEqual([
      expect.objectContaining({
        client: 'UNKNOWN',
        requests: 3,
        inputTokens: 3,
        outputTokens: 3,
        costMicroUsd: '30',
      }),
    ]);
  });

  it('groups the user breakdown rows by the client column', async () => {
    const queryRaw: Mock = vi.fn().mockResolvedValue([]);
    const repository = new AdminUsageAnalyticsRepository({
      $queryRaw: queryRaw,
    } as unknown as PrismaService);

    await repository.byClient({ userId: 'u1', from: new Date(0), to: new Date() });

    const sql = (queryRaw.mock.calls[0]?.[0] as readonly string[]).join(' ');
    expect(sql).toContain('GROUP BY client_kind');
  });

  it('serves the observability split to ADMIN_USAGE_VIEW only', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, AdminObservabilityController)).toEqual([
      'ADMIN_USAGE_VIEW',
    ]);
    expect(Reflect.getMetadata('path', AdminObservabilityController.prototype.clients)).toBe(
      'clients',
    );
  });
});
