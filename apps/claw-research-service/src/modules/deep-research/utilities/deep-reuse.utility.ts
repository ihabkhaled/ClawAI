import { isIP } from 'node:net';

import { normaliseForHash } from '../../../common/utilities/content-hash.utility';
import { redactSecrets } from '../../../common/utilities/content-safety.utility';
import { sha256Hex } from '../../../common/utilities/hash.utility';
import {
  type ResearchJob,
  ResearchJobOrigin,
  type ResearchJobSource,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../generated/prisma';
import {
  DEEP_REUSE_ACCESS_PARAM,
  DEEP_REUSE_LOCAL_HOST,
  DEEP_REUSE_NUMBER_SEPARATORS,
  DEEP_REUSE_OPAQUE_RUN,
  DEEP_REUSE_POLICY_VERSION,
  DEEP_REUSE_PRIVATE_TOPIC_PATTERNS,
  DEEP_REUSE_PROVIDER_KIND,
} from '../constants/deep-reuse.constants';
import { pageAddressesAModel } from './deep-notes.utility';
import type { DeepReuseEntry } from '../types/deep-reuse.types';

function namesSomethingPrivate(topic: string): boolean {
  const squeezed = topic.replaceAll(DEEP_REUSE_NUMBER_SEPARATORS, '');
  return DEEP_REUSE_PRIVATE_TOPIC_PATTERNS.some(
    (pattern) => pattern.test(topic) || pattern.test(squeezed),
  );
}

/**
 * True only for a job made of a public question and nothing of its owner: started on the research page, with no
 * thread, own questions or focus, and a topic with no address, number or secret in it. Any doubt is a no. This is
 * a pattern check: it cannot tell that a plainly written topic is private.
 */
export function mayShareResearch(job: ResearchJob): boolean {
  return (
    job.origin === ResearchJobOrigin.PAGE &&
    job.threadId === null &&
    job.questions.length === 0 &&
    (job.focus ?? '') === '' &&
    job.deletedAt === null &&
    redactSecrets(job.topic).redactedCount === 0 &&
    !namesSomethingPrivate(job.topic)
  );
}

/** Every part must be equal. Similar words are not enough. */
export function reuseMatchKeyOf(job: ResearchJob): string {
  return sha256Hex(
    JSON.stringify([
      DEEP_REUSE_POLICY_VERSION,
      normaliseForHash(job.topic),
      [...job.languages].sort((a, b) => a.localeCompare(b)),
      [...job.countries].sort((a, b) => a.localeCompare(b)),
      job.language ?? '',
      job.size,
      job.maxQueries,
      job.maxPages,
    ]),
  );
}

/** The address as it may be kept for others, without its fragment; null when it could be private. */
export function reusePublicUrlOf(value: string): string | null {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return null;
  }
  const host = url.hostname;
  const local =
    !host.includes('.') || DEEP_REUSE_LOCAL_HOST.test(host) || isIP(host) !== 0 || url.port !== '';
  const granting = [...url.searchParams].some(
    ([name, param]) => DEEP_REUSE_ACCESS_PARAM.test(name) || DEEP_REUSE_OPAQUE_RUN.test(param),
  );
  if (local || granting || url.username !== '' || url.password !== '') {
    return null;
  }
  if (DEEP_REUSE_OPAQUE_RUN.test(url.pathname)) {
    return null;
  }
  url.hash = '';
  return url.toString();
}

/** The sources a job may leave behind: pages it opened itself without a login, a vendor or a social post. */
export function reusableSourcesOf(sources: readonly ResearchJobSource[]): DeepReuseEntry[] {
  return sources.flatMap((source) => {
    const url = reusePublicUrlOf(source.url);
    const opened =
      source.fetched &&
      (source.readRoute === ResearchReadRoute.LIVE ||
        source.readRoute === ResearchReadRoute.ARCHIVE);
    if (
      url === null ||
      !opened ||
      source.sourceType === ResearchSourceType.SOCIAL ||
      source.providerKind === DEEP_REUSE_PROVIDER_KIND ||
      pageAddressesAModel(source)
    ) {
      return [];
    }
    return [
      {
        url,
        sourceType: source.sourceType,
        publishedAt: source.publishedAt?.toISOString() ?? null,
        language: source.language,
        country: source.country,
      },
    ];
  });
}
