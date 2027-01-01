import { randomUUID } from 'node:crypto';

import type { PrismaService } from '../../prisma.service';

type Overrides = Record<string, unknown>;

export function articleContent(markdown = 'Body'): {
  markdown: string;
  citations: Array<{ evidenceId: string; url: string }>;
} {
  return { markdown, citations: [{ evidenceId: 'e1', url: 'https://source.example.test/a' }] };
}

export async function seedRevision(
  prisma: PrismaService,
  publicationId: string,
  overrides: Overrides = {},
): Promise<string> {
  const row = await prisma.orm.public.ThreadPublicationRevision.create({
    publicationId,
    revision: 1,
    title: 'A title',
    content: articleContent(),
    contentHash: randomUUID(),
    ...overrides,
  });
  return row.id;
}

/** A revision every public read accepts. */
export const PUBLIC_REVISION = {
  reviewStatus: 'OWNER_APPROVED',
  safetyStatus: 'APPROVED',
  indexEligible: true,
} as const;

export async function seedPublication(
  prisma: PrismaService,
  overrides: Overrides = {},
): Promise<{ id: string; slug: string; ownerId: string }> {
  const row = await prisma.orm.public.ThreadPublication.create({
    ownerId: `owner-${randomUUID()}`,
    slug: `slug-${randomUUID()}`,
    ...overrides,
  });
  return { id: row.id, slug: row.slug, ownerId: row.ownerId ?? '' };
}

/** A published Thread with one public revision. */
export async function seedPublic(
  prisma: PrismaService,
  overrides: Overrides = {},
  revision: Overrides = {},
): Promise<{ id: string; slug: string; ownerId: string; revisionId: string }> {
  const publication = await seedPublication(prisma, {
    status: 'PUBLISHED',
    publishedAt: new Date(),
    generationJobId: randomUUID(),
    ...overrides,
  });
  const revisionId = await seedRevision(prisma, publication.id, {
    ...PUBLIC_REVISION,
    ...revision,
  });
  return { ...publication, revisionId };
}
