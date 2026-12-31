import { HighlightPublicationStatus } from '../../../../generated/prisma';
import type {
  HighlightPublicationPatch,
  HighlightYoutubeText,
} from '../types/highlight-publication.types';

/**
 * A fresh queue entry on the same row: no session, no bytes, no attempts. `createdAt` restarts,
 * because the queue's expiry counts from it.
 */
export function highlightRetryPatch(
  row: { generation: number },
  text: HighlightYoutubeText,
  activeKey: string,
): HighlightPublicationPatch {
  return {
    ...text,
    status: HighlightPublicationStatus.QUEUED,
    activeKey,
    errorCode: null,
    uploadSessionCipher: null,
    bytesSent: 0n,
    totalBytes: null,
    attempts: 0,
    nextAttemptAt: null,
    publishedAt: null,
    finishedEventPendingAt: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    generation: row.generation + 1,
    createdAt: new Date(),
  };
}
