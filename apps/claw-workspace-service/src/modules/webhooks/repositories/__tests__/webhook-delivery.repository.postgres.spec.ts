import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { WebhookDeliveryRepository } from '../webhook-delivery.repository';

describe.skipIf(!specDatabaseUrl)('WebhookDeliveryRepository on PostgreSQL', () => {
  let repository: WebhookDeliveryRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new WebhookDeliveryRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const input = (connectorId: string) => ({
    connectorId,
    provider: 'GITHUB' as const,
    externalDeliveryId: uid('delivery'),
    eventType: 'push',
    signatureValid: true,
    signature: 's',
    rawPayload: { zen: 'x' },
    errorMessage: null,
    ipAddress: '127.0.0.1',
    bodyBytes: 11,
  });

  it('stores a delivery once, flags publish failures and processing', async () => {
    const data = input(uid('connector'));
    const created = await repository.create(data);

    expect(await repository.findById(created.id)).toMatchObject({ rawPayload: { zen: 'x' } });
    expect((await repository.findByExternalId('GITHUB', data.externalDeliveryId))?.id).toBe(
      created.id,
    );
    await expect(repository.create(data)).rejects.toThrow();
    await repository.markProcessed(created.id);
    await repository.setPublishFailed(created.id, true);
    expect((await repository.findById(created.id))?.publishFailedAt).toBeInstanceOf(Date);
    await repository.setPublishFailed(created.id, false);
    const read = await repository.findById(created.id);
    expect(read?.publishFailedAt).toBeNull();
    expect(read?.processedAt).toBeInstanceOf(Date);
    await expect(repository.markProcessed('missing')).rejects.toThrow('WebhookDelivery');
    await expect(repository.setPublishFailed('missing', true)).rejects.toThrow('WebhookDelivery');
  });

  it('pages newest first by cursor without the raw body', async () => {
    const connectorId = uid('connector');
    const made: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      made.push((await repository.create(input(connectorId))).id);
    }
    const filters = { connectorId, provider: 'GITHUB' as const, signatureValid: true, limit: 2 };

    const first = await repository.list(filters);
    const rest = await repository.list({ ...filters, cursor: first.at(-1)?.id });

    expect([...first, ...rest].map((d) => d.id)).toEqual([...made].reverse());
    expect(first[0]).not.toHaveProperty('rawPayload');
    expect(first[0]?.bodyBytes).toBe(11);
    expect(await repository.list({ ...filters, cursor: 'missing' })).toEqual([]);
    expect(await repository.list({ ...filters, signatureValid: false })).toEqual([]);
  });
});
