import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AgentSuggestionManager } from '../../managers/agent-suggestion.manager';
import { ActivityMemoryRepository } from '../activity-memory.repository';
import { AgentSuggestionRepository } from '../agent-suggestion.repository';

describe.skipIf(!specDatabaseUrl)('Activity memory and suggestions on PostgreSQL', () => {
  let memory: ActivityMemoryRepository;
  let suggestions: AgentSuggestionRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    memory = new ActivityMemoryRepository(prisma);
    suggestions = new AgentSuggestionRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const act = (userId: string, kind: string, summary: string, occurredAt: Date = at(0)) =>
    memory.create({ userId, deviceId: 'd', kind, summary, occurredAt });

  const data = {
    summary: 's',
    occurrencesLast7d: 5,
    sourceActivityIds: ['a'],
    suggestedRecipeDsl: null,
  };

  const storedRecipe = async (id: string): Promise<string | null> => {
    const [row] = await prisma.query(
      prisma.raw
        .sql`SELECT "suggestedRecipeDsl"::text AS "dsl" FROM "agent_suggestions" WHERE "id" = ${id}`
        .returnsRow({ dsl: 'pg/text@1' })
        .build(),
    );
    return row?.dsl ?? null;
  };

  it('pages a user’s activity newest first, optionally by kind', async () => {
    const userId = randomUUID();
    await act(userId, 'build', 'old', at(-DAY_MS));
    await act(userId, 'build', 'new');
    await act(userId, 'test', 'other', at(-2 * DAY_MS));
    await act(randomUUID(), 'build', 'foreign');

    const all = await memory.listForUser(userId, 1, 10);
    expect(all.total).toBe(3);
    expect(all.data.map((row) => row.summary)).toEqual(['new', 'old', 'other']);
    expect((await memory.listForUser(userId, 1, 10, 'test')).data).toHaveLength(1);
  });

  it('keeps one pending suggestion per user and kind, and a recipe only when given one', async () => {
    const userId = randomUUID();
    const created = await suggestions.upsertPending(userId, 'build', data);
    expect(created).toMatchObject({ status: 'PENDING', sourceActivityIds: ['a'] });
    expect(await storedRecipe(created.id)).toBe('null');

    const withRecipe = await suggestions.upsertPending(userId, 'build', {
      ...data,
      summary: 't',
      occurrencesLast7d: 9,
      suggestedRecipeDsl: { steps: [] },
    });
    expect(withRecipe).toMatchObject({ id: created.id, summary: 't', occurrencesLast7d: 9 });
    expect(withRecipe.suggestedRecipeDsl).toEqual({ steps: [] });
    await suggestions.upsertPending(userId, 'build', data);
    expect(await storedRecipe(created.id)).toBe('null');
    expect((await suggestions.listForUser(userId, undefined, 1, 10)).total).toBe(1);
  });

  it('reviews a suggestion and lists by status for its owner only', async () => {
    const userId = randomUUID();
    const { id } = await suggestions.upsertPending(userId, 'k', data);

    expect(await suggestions.findByIdForUser(id, randomUUID())).toBeNull();
    const reviewed = await suggestions.setStatus(id, userId, 'DISMISSED');
    expect(reviewed).toMatchObject({ status: 'DISMISSED', reviewedByUserId: userId });
    expect((await suggestions.findByIdForUser(id, userId))?.reviewedAt).toBeInstanceOf(Date);
    expect((await suggestions.listForUser(userId, 'DISMISSED', 1, 10)).total).toBe(1);
    expect((await suggestions.listForUser(userId, 'PENDING', 1, 10)).total).toBe(0);
    await expect(suggestions.setStatus(randomUUID(), userId, 'DISMISSED')).rejects.toThrow(
      'AgentSuggestion',
    );
  });

  it('groups the last week of activity per user and kind, latest first', async () => {
    const userId = randomUUID();
    const first = await act(userId, 'build', 'first', at(-DAY_MS));
    const last = await act(userId, 'build', 'last');
    await act(userId, 'build', 'ancient', at(-30 * DAY_MS));

    const group = (await suggestions.scanActivityGroups()).find((row) => row.userId === userId);
    expect(group).toEqual({
      userId,
      kind: 'build',
      occurrences: 2,
      sampleIds: [last.id, first.id],
      latestSummary: 'last',
    });
  });

  it('turns frequent activity into a suggestion and expires an old pending one', async () => {
    const userId = randomUUID();
    for (let index = 0; index < 5; index += 1) await act(userId, 'deploy', 'x'.repeat(130));
    const old = await prisma.orm.public.AgentSuggestion.create({
      ...data,
      userId,
      kind: 'stale',
      createdAt: at(-60 * DAY_MS),
    });

    await new AgentSuggestionManager(suggestions).scanAndEmit();

    const list = await suggestions.listForUser(userId, 'PENDING', 1, 10);
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({ kind: 'deploy', occurrencesLast7d: 5 });
    expect(list.data[0]?.summary).toContain(`${'x'.repeat(117)}...`);
    expect((await suggestions.findByIdForUser(old.id, userId))?.status).toBe('EXPIRED');
  });
});
