import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { SuggestionTriggerRuleRepository } from '../suggestion-trigger-rule.repository';

describe.skipIf(!specDatabaseUrl)('SuggestionTriggerRuleRepository on PostgreSQL', () => {
  let repository: SuggestionTriggerRuleRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new SuggestionTriggerRuleRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const rule = (eventType: string, priority = 0, isActive = true) => ({
    name: uid('rule'),
    eventType,
    providerRegex: '.*',
    contentRegex: 'x',
    actionKindToSuggest: 'DRAFT',
    isActive,
    priority,
  });

  it('returns active rules of one event by priority', async () => {
    const eventType = uid('event').slice(0, 40);
    const low = await repository.createCustom(rule(eventType, 1), 'admin');
    const high = await repository.createCustom(rule(eventType, 5), 'admin');
    await repository.createCustom(rule(eventType, 9, false), 'admin');

    expect((await repository.findActiveByEvent(eventType)).map((r) => r.id)).toEqual([
      high.id,
      low.id,
    ]);
    const listed = (await repository.listAll()).map((r) => r.id);
    expect(listed.indexOf(high.id)).toBeLessThan(listed.indexOf(low.id));
    expect(low).toMatchObject({
      description: null,
      perRuleBudgetPerHour: null,
      isSystemDefault: false,
      createdBy: 'admin',
    });
    expect((await repository.findByName(low.name))?.id).toBe(low.id);
  });

  it('upserts a system default without duplicating it', async () => {
    const input = { ...rule('e'), isSystemDefault: true as const };
    const first = await repository.upsertSystemDefault(input);
    const second = await repository.upsertSystemDefault({ ...input, description: 'd' });

    expect(second).toMatchObject({ id: first.id, description: 'd', isSystemDefault: true });
  });

  it('changes only the given fields and deletes', async () => {
    const { id } = await repository.createCustom(rule('e'), 'admin');

    const updated = await repository.update(id, {
      description: 'd',
      eventType: 'f',
      providerRegex: 'p',
      contentRegex: 'c',
      actionKindToSuggest: 'SUMMARIZE',
      isActive: false,
      priority: 3,
      perRuleBudgetPerHour: 4,
    });
    expect(updated).toMatchObject({ eventType: 'f', priority: 3, perRuleBudgetPerHour: 4 });
    expect(await repository.update(id, { priority: 2 })).toMatchObject({
      priority: 2,
      description: 'd',
      contentRegex: 'c',
    });
    await repository.deleteById(id);
    expect(await repository.findById(id)).toBeNull();
    await expect(repository.deleteById(id)).rejects.toThrow('SuggestionTriggerRule');
    await expect(repository.update(id, { priority: 1 })).rejects.toThrow();
  });
});
