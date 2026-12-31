import { DEEP_RESEARCH_POLL_MS } from '@/constants/deep-research.constants';
import { DeepShareState } from '@/enums/deep-share-state.enum';

/** The public page of a shared report. The token follows as a `#fragment`, which no server or log sees. */
export const DEEP_SHARE_PATH = '/shares/deep-research';
export const DEEP_SHARE_PATH_PREFIX = '/shares/';
export const DEEP_SHARE_PUBLIC_API_PATH = '/research/deep/shared';
export const DEEP_SHARE_TRANSLATION_API_PATH = '/research/deep/shared/translations';

export const DEEP_SHARE_ROBOTS = 'noindex, nofollow, noarchive, nosnippet';
export const DEEP_SHARE_CACHE_CONTROL = 'private, no-store';

/** While the research runs, and after it (so a stopped link clears an open page). */
export const DEEP_SHARE_LIVE_POLL_MS = DEEP_RESEARCH_POLL_MS * 3;
export const DEEP_SHARE_SETTLED_POLL_MS = DEEP_RESEARCH_POLL_MS * 15;

export const DEEP_SHARE_NOT_FOUND_STATUS = 404;
// invariant(wire): the HTTP status of a refused limit.
export const DEEP_SHARE_TRANSLATION_LIMIT_STATUS = 429;

export const DEEP_SHARE_NO_END = 'none';
export const DEEP_SHARE_DEFAULT_LIFETIME = '168';

/** The values research-service accepts (hours), with their labels. */
export const DEEP_SHARE_LIFETIME_OPTIONS: readonly { value: string; labelKey: string }[] = [
  { value: '2', labelKey: 'deepResearchShare.hours2' },
  { value: '3', labelKey: 'deepResearchShare.hours3' },
  { value: '12', labelKey: 'deepResearchShare.hours12' },
  { value: '168', labelKey: 'deepResearchShare.days7' },
  { value: '720', labelKey: 'deepResearchShare.days30' },
  { value: DEEP_SHARE_NO_END, labelKey: 'deepResearchShare.never' },
];

export const DEEP_SHARE_STATE_KEYS: Readonly<Record<DeepShareState, string>> = {
  [DeepShareState.WAITING]: 'deepResearchShare.waiting',
  [DeepShareState.WORKING]: 'deepResearchShare.working',
  [DeepShareState.WRITING]: 'deepResearchShare.writing',
  [DeepShareState.FINISHED]: 'deepResearchShare.finished',
  [DeepShareState.STOPPED]: 'deepResearchShare.stopped',
};
