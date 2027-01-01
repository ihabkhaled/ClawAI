import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { HostRuleKind } from '../../../../common/enums/host-rule-kind.enum';
import { HostRuleMatch } from '../../../../common/enums/host-rule-match.enum';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { HostRulesRepository } from '../host-rules.repository';

describe.skipIf(!specDatabaseUrl)('HostRulesRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: HostRulesRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new HostRulesRepository(database.prisma);
  });

  afterAll(async () => close());

  it('adds a rule once, lists them ordered and deletes by id', async () => {
    const prefix = uid('h');
    const rule = (
      pattern: string,
      kind: HostRuleKind,
    ): Parameters<typeof repository.create>[0] => ({
      kind,
      match: HostRuleMatch.HOST,
      pattern,
      note: null,
      createdBy: 'admin',
    });
    const before = await repository.count();

    const b = await repository.create(rule(`${prefix}-b`, HostRuleKind.DENY));
    const a = await repository.create(rule(`${prefix}-a`, HostRuleKind.DENY));
    expect(await repository.create(rule(`${prefix}-a`, HostRuleKind.DENY))).toBeNull();

    expect(await repository.count()).toBeGreaterThanOrEqual(before + 2);
    const mine = (await repository.findAll()).filter((row) => row.pattern.startsWith(prefix));
    expect(mine.map((row) => row.id)).toEqual([a?.id, b?.id]);
    expect(await repository.delete(a?.id ?? '')).toMatchObject({ pattern: `${prefix}-a` });
    expect(await repository.delete(a?.id ?? '')).toBeNull();
  });
});
