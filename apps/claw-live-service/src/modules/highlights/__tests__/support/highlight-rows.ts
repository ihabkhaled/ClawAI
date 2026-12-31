import { randomUUID } from 'node:crypto';

import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

type Overrides = Record<string, unknown>;

export { seedJob } from '../../engine/__tests__/support/highlight-engine-world';

/** A clip with its candidate and one rendition, on a job seeded with `seedJob`. */
export async function seedClip(
  prisma: PrismaService,
  jobId: string,
  overrides: Overrides = {},
): Promise<{ clipId: string; candidateId: string; renditionId: string }> {
  const candidate = await prisma.orm.public.HighlightCandidate.create({
    jobId,
    candidateKey: randomUUID(),
    startMs: 0,
    endMs: 30_000,
    category: 'CLUTCH',
    reason: 'why',
    evidence: [{ atMs: 1 }],
    details: { why: 'details' },
  });
  const clip = await prisma.orm.public.HighlightClip.create({
    jobId,
    candidateId: candidate.id,
    rank: 1,
    startMs: 0,
    endMs: 30_000,
    category: 'CLUTCH',
    language: 'en',
    status: 'READY',
    title: 'title',
    description: 'description',
    tags: 'a,b',
    ...overrides,
  });
  const rendition = await prisma.orm.public.HighlightRendition.create({
    clipId: clip.id,
    aspect: 'PORTRAIT',
    status: 'READY',
    spec: { caption: 'layout' },
  });
  return { clipId: clip.id, candidateId: candidate.id, renditionId: rendition.id };
}

export async function seedAsset(
  prisma: PrismaService,
  jobId: string,
  kind: 'SOURCE' | 'AUDIO' | 'CLIP_VIDEO' | 'THUMBNAIL',
  overrides: Overrides = {},
): Promise<string> {
  const asset = await prisma.orm.public.HighlightAsset.create({
    jobId,
    kind,
    relativePath: `spec/${jobId}/${randomUUID()}`,
    sha256: 'x',
    ...overrides,
  });
  return asset.id;
}
