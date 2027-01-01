import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { allowedAccess } from '../../../generation-access/__tests__/access.fixture';
import { PublicationSafetyRepository } from '../../repositories/publication-safety.repository';
import { PublicationsRepository } from '../../repositories/publications.repository';
import { safetyResolutionOptions } from '../../utilities/publication-safety-options.utility';
import { describePublicationSafety } from '../../utilities/publication-safety.utility';
import { PublicationSafetyResolutionService } from '../publication-safety-resolution.service';

// 2026-12-03: hiding a private key replaced only its BEGIN line, so the key body was published.
// Armor lines and key material are put together at run time: no key-shaped literal in the source.
const DASHES = '-'.repeat(5);
const armor = (edge: 'BEGIN' | 'END', label: string): string =>
  `${DASHES}${edge} ${label}PRIVATE KEY${label === 'PGP ' ? ' BLOCK' : ''}${DASHES}`;
const line64 = 'Qx7+'.repeat(16);
const line40 = 'aB3/'.repeat(10);
const tail = 'Zm9v1w==';
const MATERIAL = [line64, line40, tail];
const BEFORE = '# Incident\n\nThis is the key that leaked:\n\n```\n';
const AFTER = '\n```\n\nIt was rotated the same day.';
const LABELS = ['', 'RSA ', 'EC ', 'DSA ', 'OPENSSH ', 'ENCRYPTED ', 'PGP '];

const full = (label: string): string =>
  [armor('BEGIN', label), ...MATERIAL, armor('END', label)].join('\n');
const truncated = (label: string): string => [armor('BEGIN', label), ...MATERIAL].join('\n');
const article = (key: string): string => `${BEFORE}${key}${AFTER}`;

const CASES: Array<[string, string]> = [
  ...LABELS.map((label): [string, string] => [`a "${label}PRIVATE KEY" block`, full(label)]),
  ['a block cut before its END line', truncated('')],
  ['an encrypted block cut before its END line', truncated('ENCRYPTED ')],
];

function expectNoKey(text: string): void {
  for (const material of [...MATERIAL, line64.slice(0, 12), `END `]) {
    expect(text).not.toContain(material);
  }
  expect(text).not.toContain('PRIVATE KEY');
}

/** Stores the draft as the generation job does and answers what the revision was stored with. */
async function storeDraft(markdown: string): Promise<{ safetyStatus: string }> {
  const upsert = vi.fn().mockResolvedValue({});
  const tx = {
    threadPublication: {
      findUnique: vi.fn().mockResolvedValue({ status: 'DRAFT' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    threadPublicationRevision: { upsert },
  };
  const repository = new PublicationsRepository(
    prismaDouble({
      $transaction: vi.fn((operation: (transaction: unknown) => unknown) => operation(tx)),
    }),
  );
  await repository.savePrivateDraft('p1', {
    markdown,
    citations: [],
    judgeScore: 90,
    criticScore: 90,
  });
  return upsert.mock.calls[0]?.[0].create;
}

/** The owner presses "hide the details" on a blocked, reviewed draft; answers what is stored. */
async function hideDetails(markdown: string): Promise<{ title: string; content: object }> {
  const create = vi.fn().mockResolvedValue({ id: 'r2' });
  const row = {
    id: 'r1',
    revision: 1,
    content: { markdown, citations: [] },
    safetyStatus: 'REVIEW_REQUIRED',
    judgeScore: 90,
    criticScore: 90,
    validatedAt: new Date(),
  };
  const tx = {
    threadPublicationRevision: {
      findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(row),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      create,
    },
    threadPublication: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  const repository = new PublicationSafetyRepository(
    prismaDouble({
      threadPublicationRevision: { findFirst: vi.fn().mockResolvedValue(row) },
      threadPublication: { findFirst: vi.fn().mockResolvedValue({ safetyConsents: [] }) },
      $transaction: vi.fn((operation: (transaction: unknown) => unknown) => operation(tx)),
    }),
  );
  const service = new PublicationSafetyResolutionService(
    repository,
    { syncBoard: vi.fn() } as never,
    allowedAccess(),
  );
  await service.resolve('p1', 'o1', {
    action: 'REDACT',
    idempotencyKey: 'k1',
    correlationId: 'c1',
    capMicroUsd: 1_000_000,
  });
  return create.mock.calls[0]?.[0].data;
}

/** What an anonymous reader gets for that stored revision. */
async function readPublic(stored: { title: string; content: object }): Promise<string> {
  const repository = new PublicationsRepository(
    prismaDouble({
      threadPublication: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'p1',
          slug: 's',
          ownerId: 'o1',
          contentLocale: 'en',
          publicationType: 'article',
          publishedAt: new Date(),
          viewCount: 0,
          readerCount: 0,
          revisions: [{ revision: 2, ...stored }],
        }),
      },
    }),
  );
  const found = await repository.findPublic('s');
  return JSON.stringify(found);
}

describe('a private key never reaches a public reader', () => {
  it.each(CASES)('blocks a draft holding %s', async (_name, key) => {
    await expect(storeDraft(article(key))).resolves.toMatchObject({
      safetyStatus: 'REVIEW_REQUIRED',
    });
  });

  it.each(CASES)('hides the whole of %s and keeps the text around it', async (_name, key) => {
    const stored = await hideDetails(article(key));

    expect(stored.content).toMatchObject({ markdown: article('••••') });
    expectNoKey(await readPublic(stored));
  });

  it('hides two blocks, and a key written on one escaped line', async () => {
    const escaped = full('RSA ').replaceAll('\n', '\\n');
    const stored = await hideDetails(`${article(full(''))}\n\n{"key":"${escaped}"}`);

    expectNoKey(await readPublic(stored));
    expect(JSON.stringify(stored.content)).toContain('It was rotated the same day.');
  });

  it('does not leave part of a key behind when another secret shape is glued to its header', async () => {
    const glued = `password=${'A'.repeat(20)}${full('')}`;

    expectNoKey(await readPublic(await hideDetails(article(glued))));
  });

  it('offers hiding but never consent, and shows the owner no key material', () => {
    const markdown = `${article(full(''))}\nWrite to person@example.com`;

    expect(safetyResolutionOptions(markdown, [], new Set())).toEqual({
      canRedact: true,
      canConsent: false,
    });
    const shown = JSON.stringify(describePublicationSafety(markdown).findings);
    expect(shown).not.toContain(line64.slice(0, 8));
    expect(shown).not.toContain(line40.slice(0, 8));
    expect(shown).not.toContain(tail);
  });

  it.each([
    ['headers with no end', `${armor('BEGIN', '')}\n`],
    ['end lines only', `${armor('END', '')}\n`],
    ['dashes', '-'],
  ])('stays fast on 200,000 characters of %s', (_name, unit) => {
    const text = unit.repeat(Math.ceil(200_000 / unit.length)).slice(0, 200_000);
    const startedAt = performance.now();
    safetyResolutionOptions(text, [], new Set());
    expect(performance.now() - startedAt).toBeLessThan(5_000);
  });
});
