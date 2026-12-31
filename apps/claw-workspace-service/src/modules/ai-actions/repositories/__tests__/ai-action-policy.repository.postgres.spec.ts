import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import { AutomationPreferenceService } from '../../services/automation-preference.service';
import { AiActionPolicyRepository } from '../ai-action-policy.repository';
import { AutomationPreferenceRepository } from '../automation-preference.repository';

describe.skipIf(!specDatabaseUrl)('AI action policy and preference repositories', () => {
  let policies: AiActionPolicyRepository;
  let preferences: AutomationPreferenceRepository;
  let close: () => Promise<void>;
  let enqueue: (userId: string, createdAt: Date) => Promise<unknown>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    policies = new AiActionPolicyRepository(database.prisma);
    preferences = new AutomationPreferenceRepository(database.prisma);
    enqueue = (userId, createdAt) =>
      Promise.resolve(
        database.prisma.orm.public.AiActionApprovalQueue.create({
          userId,
          actionKind: 'DRAFT',
          draftPayload: {},
          createdAt,
        }),
      );
    close = database.close;
  });

  afterAll(async () => close());

  const fields = {
    kind: 'ALLOW',
    description: null,
    providerRegex: '.*',
    actionKindRegex: '.*',
    riskMaxLabel: 'LOW',
    riskMaxScore: 30,
    priority: 0,
    requireReason: false,
    isActive: true,
    isSystemDefault: false,
    createdBy: null,
  } as const;

  it('lists active policies by priority and maintains them', async () => {
    const low = await policies.create({ ...fields, name: uid('b'), priority: 1 });
    const high = await policies.create({ ...fields, name: uid('a'), priority: 9 });
    const off = await policies.create({ ...fields, name: uid('c'), isActive: false });
    const mine = [low.id, high.id, off.id];
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id).filter((id) => mine.includes(id));

    expect(ids(await policies.findActive())).toEqual([high.id, low.id]);
    expect(ids(await policies.listAll())).toEqual([high.id, low.id, off.id]);
    expect((await policies.findById(low.id))?.name).toBe(low.name);
    expect((await policies.findByName(high.name))?.id).toBe(high.id);
    expect((await policies.update(low.id, { riskMaxScore: 70 })).riskMaxScore).toBe(70);
    await expect(policies.create({ ...fields, name: low.name })).rejects.toThrow();
    await policies.deleteById(off.id);
    await expect(policies.deleteById(off.id)).rejects.toThrow('AiActionPolicy');
    await expect(policies.update(off.id, {})).rejects.toThrow();
  });

  it('upserts a system default by name', async () => {
    const name = uid('system');
    const first = await policies.upsertSystemDefault(name, fields);
    const second = await policies.upsertSystemDefault(name, { ...fields, kind: 'DENY' });

    expect(second).toMatchObject({ id: first.id, kind: 'DENY' });
  });

  it('stores one preference per user and action kind, with defaults', async () => {
    const userId = uid('user');
    const created = await preferences.upsert(userId, 'DRAFT', {});
    await preferences.upsert(userId, 'CREATE_TICKET', {
      isEnabled: false,
      autoApproveBelowRiskScore: 20,
      perDayBudget: 3,
      providers: ['JIRA'],
    });
    const updated = await preferences.upsert(userId, 'DRAFT', { perDayBudget: 7 });

    expect(created).toMatchObject({
      isEnabled: true,
      autoApproveBelowRiskScore: null,
      perDayBudget: null,
      providers: [],
    });
    expect(updated).toMatchObject({ id: created.id, perDayBudget: 7, isEnabled: true });
    expect((await preferences.listByUser(userId)).map((p) => p.actionKind)).toEqual([
      'CREATE_TICKET',
      'DRAFT',
    ]);
    expect(await preferences.findOne(userId, 'CREATE_TICKET')).toMatchObject({
      isEnabled: false,
      autoApproveBelowRiskScore: 20,
      perDayBudget: 3,
      providers: ['JIRA'],
    });
    expect(await preferences.findOne(uid('user'), 'DRAFT')).toBeNull();
  });

  it('shows every action kind, with the stored choice where there is one', async () => {
    const userId = uid('user');
    await preferences.upsert(userId, 'DRAFT', { isEnabled: false, providers: ['GMAIL'] });

    const listed = await new AutomationPreferenceService(preferences).listForUser(userId);

    expect(listed.find((p) => p.actionKind === 'DRAFT')).toMatchObject({
      isEnabled: false,
      providers: ['GMAIL'],
    });
    expect(listed.find((p) => p.actionKind === 'SUMMARIZE')).toMatchObject({
      isEnabled: true,
      providers: [],
    });
  });

  it('counts only the queue rows created since UTC midnight', async () => {
    const userId = uid('user');
    const midnight = new Date();
    midnight.setUTCHours(0, 0, 0, 0);
    await enqueue(userId, new Date(midnight.getTime() - 1000));
    await enqueue(userId, new Date(midnight.getTime() + 1000));
    await enqueue(userId, new Date());

    expect(await preferences.countTodayForBudget(userId, 'DRAFT')).toBe(2);
    expect(await preferences.countTodayForBudget(userId, 'SUMMARIZE')).toBe(0);
  });
});
