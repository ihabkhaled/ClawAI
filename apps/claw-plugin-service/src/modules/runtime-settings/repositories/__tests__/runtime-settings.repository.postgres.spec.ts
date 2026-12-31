import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { RunLedgerSettingsRepository } from '../../../run-ledger/repositories/run-ledger-settings.repository';
import { RuntimeSettingsRepository } from '../runtime-settings.repository';

describe.skipIf(!specDatabaseUrl)('setting readers on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
  });

  afterAll(async () => close());

  it('returns only the keys asked for, with their JSON values', async () => {
    const [asked, other] = [uid('key'), uid('key')];
    await prisma.orm.public.PluginSetting.create({ key: asked, value: [1, 'two'] });
    await prisma.orm.public.PluginSetting.create({ key: other, value: 2 });
    const expected = [{ key: asked, value: [1, 'two'] }];

    expect(await new RuntimeSettingsRepository(prisma).findByKeys([asked])).toEqual(expected);
    expect(await new RunLedgerSettingsRepository(prisma).findByKeys([asked])).toEqual(expected);
  });
});
