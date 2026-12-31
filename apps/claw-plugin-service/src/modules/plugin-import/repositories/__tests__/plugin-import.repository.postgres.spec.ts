import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ImportInstallOutcome } from '../../../../common/enums/import-install-outcome.enum';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { IMPORT_QUOTA } from '../../constants/plugin-import.constants';
import {
  type DraftRecord,
  type ImportPreview,
  type NewDraft,
} from '../../types/plugin-import.types';
import { PluginImportRepository } from '../plugin-import.repository';

describe.skipIf(!specDatabaseUrl)('PluginImportRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: PluginImportRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PluginImportRepository(prisma);
  });

  afterAll(async () => close());

  const draft = (userId: string): NewDraft => ({
    userId,
    sourceKind: 'GITHUB',
    sourceRef: 'o/r',
    commitSha: null,
    checksum: 'sum',
    preview: { name: 'n', version: '1' } as unknown as ImportPreview,
    files: [{ path: 'SKILL.md', content: 'héllo' }],
    totalBytes: 6,
  });

  const install = (
    saved: DraftRecord,
    nameKey: string,
  ): ReturnType<typeof repository.installDraft> => repository.installDraft(saved, nameKey);

  it('keeps the newest drafts, readable only by their owner', async () => {
    const userId = uid('user');
    const created: DraftRecord[] = [];
    for (let index = 0; index <= IMPORT_QUOTA.maxDrafts; index += 1) {
      created.push(await repository.createDraft(draft(userId)));
      await new Promise((resolve) => setTimeout(resolve, 3));
    }
    const last = created.at(-1) as DraftRecord;

    expect(await repository.findDraft(created[0]?.id ?? '', userId)).toBeNull();
    expect(await repository.findDraft(last.id, uid('user'))).toBeNull();
    expect(await repository.findDraft(last.id, userId)).toMatchObject({
      files: [{ path: 'SKILL.md', content: 'héllo' }],
      preview: { name: 'n' },
      expiresAt: last.expiresAt,
    });
  });

  it('installs a draft once, refuses a second of that name and removes it for its owner', async () => {
    const userId = uid('user');
    const saved = await repository.createDraft(draft(userId));

    const installed = await install(saved, 'n');
    expect(installed).toMatchObject({
      outcome: ImportInstallOutcome.INSTALLED,
      record: { name: 'n', totalBytes: 6, fileCount: 1 },
    });
    expect(await repository.findDraft(saved.id, userId)).toBeNull();
    expect(await install(saved, 'n')).toEqual({ outcome: ImportInstallOutcome.DUPLICATE });

    const [record] = await repository.list(userId);
    const id = record?.id ?? '';
    expect((await repository.findOwned(id, userId))?.name).toBe('n');
    expect(await repository.findOwned(id, uid('user'))).toBeNull();
    expect(await repository.remove(id, uid('user'))).toBe(false);
    expect(await repository.remove(id, userId)).toBe(true);
    expect(await repository.list(userId)).toEqual([]);
    const audit = await prisma.orm.public.PluginImportAudit.where({ userId }).all();
    expect(audit.map((row) => row.action).sort()).toEqual(['IMPORT', 'REMOVE']);
  });

  it('enforces both quotas inside the install', async () => {
    const userId = uid('user');
    const saved = await repository.createDraft(draft(userId));
    const big = {
      ...saved,
      files: [{ path: 'a', content: 'x'.repeat(IMPORT_QUOTA.maxTotalBytes + 1) }],
    };
    expect(await install(big, 'big')).toEqual({ outcome: ImportInstallOutcome.QUOTA_BYTES });
    for (let index = 0; index < IMPORT_QUOTA.maxPlugins; index += 1) {
      await install({ ...saved, files: [] }, `p${String(index)}`);
    }
    expect(await install(saved, 'one-more')).toEqual({
      outcome: ImportInstallOutcome.QUOTA_PLUGINS,
    });
  });
});
