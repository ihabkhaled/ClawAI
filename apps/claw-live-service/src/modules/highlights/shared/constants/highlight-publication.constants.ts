import type { Prisma } from '../../../../generated/prisma';

/**
 * The idempotency key of a job's automatic uploads is this prefix and the job id. A request header
 * can never start with it (its pattern has no `/`), so the key alone says an upload is automatic.
 */
export const HIGHLIGHT_AUTO_KEY_PREFIX = 'auto/';

/** What the owner's view of one upload needs beside its row. */
export const HIGHLIGHT_PUBLICATION_INCLUDE = {
  rendition: { select: { aspect: true } },
  account: { select: { channelTitle: true } },
} satisfies Prisma.HighlightPublicationInclude;
