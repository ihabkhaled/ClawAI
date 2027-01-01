import { HighlightSourceFetchDayRepository } from '../repositories/highlight-source-fetch-day.repository';
import { highlightSourceFetchTokenAad } from '../utilities/highlight-source-fetch-aad.utility';
import { highlightSourceFetchDay } from '../utilities/highlight-source-fetch-day.utility';
import { highlightSourceFetchStoredQuality } from '../utilities/highlight-source-fetch-stored-quality.utility';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('highlightSourceFetchDay', () => {
  it('is the UTC date, whatever the local clock says', () => {
    expect(highlightSourceFetchDay(new Date('2026-12-13T23:59:59.999Z'))).toBe('2026-12-13');
    expect(highlightSourceFetchDay(new Date('2026-12-14T00:00:00.000Z'))).toBe('2026-12-14');
  });

  it('defaults to now', () => {
    expect(highlightSourceFetchDay()).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
  });
});

describe('highlightSourceFetchTokenAad', () => {
  it('binds the token to the one settings row and column', () => {
    expect(highlightSourceFetchTokenAad()).toBe(
      'highlight_source_fetch_config:singleton:api_token',
    );
  });
});

describe('highlightSourceFetchStoredQuality', () => {
  it.each([360, 480, 720, 1080])('keeps %i', (value) => {
    expect(highlightSourceFetchStoredQuality(value)).toBe(value);
  });

  it('falls back to 720 for a number that is not offered', () => {
    expect(highlightSourceFetchStoredQuality(144)).toBe(720);
  });
});

/** Runs the repository's one statement against a model of Postgres' lock-then-recheck, in memory. */
function fakePrisma() {
  const rows = new Map<string, { facts: number; link: number }>();
  const sqlSeen: string[] = [];
  const queryRaw = vi.fn(async (strings: readonly string[], ...values: unknown[]) => {
    sqlSeen.push(strings.join('?'));
    const day = String(values[0]);
    const isFacts = values[1] === 1;
    const cap = Number(values.at(-1));
    const row = rows.get(day);
    if (row === undefined) {
      if (cap <= 0) return [];
      rows.set(day, isFacts ? { facts: 1, link: 0 } : { facts: 0, link: 1 });
      return [{ day }];
    }
    if (row.facts + row.link >= cap) return [];
    if (isFacts) row.facts += 1;
    else row.link += 1;
    return [{ day }];
  });
  const findUnique = vi.fn(async ({ where }: { where: { day: string } }) => {
    const row = rows.get(where.day);
    return row === undefined
      ? null
      : { day: where.day, factsCalls: row.facts, linkCalls: row.link };
  });
  return { prisma: { $queryRaw: queryRaw, highlightSourceFetchDay: { findUnique } }, sqlSeen };
}

describe('HighlightSourceFetchDayRepository', () => {
  it('admits calls of both kinds up to the cap together, then no more', async () => {
    const { prisma } = fakePrisma();
    const repository = new HighlightSourceFetchDayRepository(prismaDouble(prisma));

    expect(await repository.admit('2026-12-13', 'facts', 3)).toBe(true);
    expect(await repository.admit('2026-12-13', 'link', 3)).toBe(true);
    expect(await repository.admit('2026-12-13', 'facts', 3)).toBe(true);
    expect(await repository.admit('2026-12-13', 'link', 3)).toBe(false);
    expect(await repository.count('2026-12-13')).toBe(3);
  });

  it('admits nothing at a cap of 0, not even the first call of the day', async () => {
    const { prisma } = fakePrisma();
    const repository = new HighlightSourceFetchDayRepository(prismaDouble(prisma));

    expect(await repository.admit('2026-12-13', 'link', 0)).toBe(false);
    expect(await repository.count('2026-12-13')).toBe(0);
  });

  it('counts each UTC day on its own', async () => {
    const { prisma } = fakePrisma();
    const repository = new HighlightSourceFetchDayRepository(prismaDouble(prisma));

    await repository.admit('2026-12-13', 'facts', 1);

    expect(await repository.admit('2026-12-14', 'facts', 1)).toBe(true);
    expect(await repository.count('2026-12-15')).toBe(0);
  });

  it('is ONE statement that checks the cap and takes the call, with every value a parameter', async () => {
    const { prisma, sqlSeen } = fakePrisma();
    const repository = new HighlightSourceFetchDayRepository(prismaDouble(prisma));

    await repository.admit('2026-12-13', 'link', 5);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(sqlSeen[0]).toMatch(/INSERT INTO highlight_source_fetch_days/u);
    expect(sqlSeen[0]).toMatch(/ON CONFLICT \(day\) DO UPDATE/u);
    expect(sqlSeen[0]).toMatch(/link_calls = highlight_source_fetch_days\.link_calls \+ \?::int/u);
    expect(sqlSeen[0]).toMatch(/facts_calls \+ highlight_source_fetch_days\.link_calls < /u);
    expect(sqlSeen[0]).toMatch(/RETURNING day/u);
    expect(sqlSeen[0]).not.toContain('2026-12-13');
  });
});
