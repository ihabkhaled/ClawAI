import { vi } from 'vitest';
import { SettingsError, SettingSource, type StoredSettingRow } from '@claw/shared-settings';

import { InMemorySettingsRepository } from '../../__tests__/support/in-memory-settings-repository.helper';
import { createSettingsReader } from '../../__tests__/support/settings-reader.helper';
import { paymentSettingsRegistry } from '../../settings/payment.settings';
import { TunableSettingsSeederService } from '../tunable-settings-seeder.service';

function build() {
  const repository = new InMemorySettingsRepository();
  const reader = createSettingsReader(() => repository.list());
  const seeder = new TunableSettingsSeederService(repository as never, reader);
  return { repository, reader, seeder };
}

describe('TunableSettingsSeederService', () => {
  it('inserts the default of every definition on a fresh table', async () => {
    const { repository, seeder } = build();

    await expect(seeder.seed()).resolves.toBe(paymentSettingsRegistry.definitions.length);

    expect(repository.rows.get('payment.checkoutSessionTtlMs')).toMatchObject({
      value: '1800000',
      version: 1,
      updatedBy: null,
    });
    expect(repository.rows.get('payment.outboxDrainBatchSize')?.value).toBe('50');
    expect(repository.rows.get('payment.adminUserRecentInvoiceLimit')?.value).toBe('24');
    expect(repository.rows.get('payment.invoiceDeliveryBatchSize')?.value).toBe('20');
    expect(repository.rows.get('payment.planCatalogTimeoutMs')?.value).toBe('5000');
    expect(repository.rows.get('payment.planCatalogTimeoutMs')?.defaultHash).toMatch(
      /^[0-9a-f]{16}$/u,
    );
  });

  it('is idempotent: a second boot inserts nothing', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const before = JSON.stringify([...repository.rows.values()]);

    await expect(seeder.seed()).resolves.toBe(0);

    expect(JSON.stringify([...repository.rows.values()])).toBe(before);
  });

  it('never overwrites a value an admin set, and adds only the key that is missing', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    repository.rows.set('payment.adminUserRecentInvoiceLimit', {
      ...(repository.rows.get('payment.adminUserRecentInvoiceLimit') as StoredSettingRow),
      value: '25',
      version: 4,
    });
    repository.rows.delete('payment.planCatalogTimeoutMs');

    await expect(seeder.seed()).resolves.toBe(1);

    expect(repository.rows.get('payment.adminUserRecentInvoiceLimit')).toMatchObject({
      value: '25',
      version: 4,
    });
    expect(repository.rows.get('payment.planCatalogTimeoutMs')?.value).toBe('5000');
  });

  it('hands only the missing rows to the INSERT, never the whole registry', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const insert = vi.spyOn(repository, 'insertDefaults');
    repository.rows.delete('payment.planCatalogTimeoutMs');

    await seeder.seed();

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0].map((row) => row.key)).toEqual([
      'payment.planCatalogTimeoutMs',
    ]);
  });

  it('does not call the INSERT at all when nothing is missing', async () => {
    const { repository, seeder } = build();
    await seeder.seed();
    const insert = vi.spyOn(repository, 'insertDefaults');

    await seeder.seed();

    expect(insert).not.toHaveBeenCalled();
  });

  it('soft-fails on a database error: boot continues and the reader serves defaults', async () => {
    const { repository, reader, seeder } = build();
    repository.failList = true;

    await expect(seeder.onModuleInit()).resolves.toBeUndefined();

    expect(reader.get(paymentSettingsRegistry.settings.planCatalogTimeoutMs)).toBe(5_000);
    expect(reader.inspect('payment.planCatalogTimeoutMs').source).toBe(SettingSource.Default);
    // The money key does not guess: with no table ever read, the checkout lifetime refuses.
    expect(() => reader.get(paymentSettingsRegistry.settings.checkoutSessionTtlMs)).toThrow(
      SettingsError,
    );
  });

  it('loads the reader on boot so the first read already sees stored values', async () => {
    const { repository, reader, seeder } = build();
    await seeder.seed();
    repository.rows.set('payment.planCatalogTimeoutMs', {
      ...(repository.rows.get('payment.planCatalogTimeoutMs') as StoredSettingRow),
      value: '2500',
    });

    await seeder.onModuleInit();

    expect(reader.get(paymentSettingsRegistry.settings.planCatalogTimeoutMs)).toBe(2_500);
  });
});
