import { createHmac, randomBytes } from 'node:crypto';
import { hashBearerToken } from '@claw/shared-utilities';

import { ResearchJobStatus } from '../../../generated/prisma';
import { redactSecrets } from '../../../common/utilities/content-safety.utility';
import { DEEP_SHARE_PEPPER_LABEL, DEEP_SHARE_TOKEN_BYTES } from '../constants/deep-share.constants';
import type {
  DeepShareJob,
  DeepSharePublicView,
  DeepShareSource,
  DeepShareSourceRow,
  DeepShareState,
} from '../types/deep-share.types';
import { citedSources, cleanReportAddresses, publicUrlOf } from './deep-share-address.utility';

const MS_PER_HOUR = 3_600_000;

export const newShareToken = (): string =>
  randomBytes(DEEP_SHARE_TOKEN_BYTES).toString('base64url');

/** Keyed, so a copy of the database alone cannot test a guessed or found token. */
export const hashShareToken = (token: string, secret: string): string =>
  hashBearerToken(
    token,
    createHmac('sha256', secret).update(DEEP_SHARE_PEPPER_LABEL).digest('hex'),
  );

export const shareEndOf = (hours: number | null, now: Date): Date | null =>
  hours === null ? null : new Date(now.getTime() + hours * MS_PER_HOUR);

/** The link ends at the earliest of its own end and the report's. */
export function shareEndsAt(shareEnd: Date | null, reportEnd: Date | null): Date | null {
  if (shareEnd === null || reportEnd === null) {
    return shareEnd ?? reportEnd;
  }
  return shareEnd < reportEnd ? shareEnd : reportEnd;
}

function shareStateOf(status: ResearchJobStatus): DeepShareState {
  switch (status) {
    case ResearchJobStatus.RUNNING: {
      return 'working';
    }
    case ResearchJobStatus.WRITING: {
      return 'writing';
    }
    case ResearchJobStatus.COMPLETED:
    case ResearchJobStatus.COMPLETED_PARTIAL: {
      return 'finished';
    }
    case ResearchJobStatus.CANCELLED:
    case ResearchJobStatus.FAILED: {
      return 'stopped';
    }
    default: {
      // Queued, paused and every other wait look the same: why it waits is the owner's business.
      return 'waiting';
    }
  }
}

function shareSourcesOf(rows: readonly DeepShareSourceRow[]): DeepShareSource[] {
  return rows.flatMap((row) => {
    const url = publicUrlOf(row.url);
    return url === null
      ? []
      : [
          {
            url,
            host: row.host,
            title: row.title === null ? null : redactSecrets(row.title).text,
            citationIndex: row.citationIndex,
          },
        ];
  });
}

/** A report as anyone but its owner may see it: no credential in a link, no secret in the text. */
export const publicReportTextOf = (markdown: string): string =>
  redactSecrets(cleanReportAddresses(markdown)).text;

/** An explicit field list: a new column of a job is private until it is added here. */
export function publicShareViewOf(
  job: DeepShareJob,
  sources: readonly DeepShareSourceRow[],
  expiresAt: Date | null,
  translationEnabled = false,
): DeepSharePublicView {
  const edited = job.reportRevision > 0;
  const written = job.reportMarkdown;
  return {
    state: shareStateOf(job.status),
    reportMarkdown: written === null ? null : publicReportTextOf(written),
    pagesRead: job.pagesRead,
    sourcesFound: job.sourcesFound,
    // An edited report lists what its text still cites, so a removed source does not stay on show.
    sources: shareSourcesOf(edited ? citedSources(sources, written ?? '') : sources),
    expiresAt: expiresAt?.toISOString() ?? null,
    edited,
    revision: job.reportRevision,
    translationEnabled,
  };
}
