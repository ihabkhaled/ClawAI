import { DeepResearchPriceLineKey } from '@claw/shared-types';

import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';

/** Videos whose transcript is read by the paid vendor read; other sites publish captions the page reader takes. */
// invariant(protocol): the hosts of the links the transcript read accepts.
export const DEEP_VIDEO_HOSTS: readonly string[] = [
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
];

/** The video option runs once the job's own searching is over, never after its time or the providers are gone. */
export const DEEP_VIDEO_AFTER: ReadonlySet<DeepJobStopReason> = new Set([
  DeepJobStopReason.COST_CAP,
  DeepJobStopReason.QUERY_CAP,
  DeepJobStopReason.PAGE_CAP,
  DeepJobStopReason.SATURATED,
  DeepJobStopReason.NO_NEW_QUERIES,
]);

export const DEEP_VIDEO_OPERATION_PREFIX = 'video:';

/** The price line the option pays from. */
export const DEEP_VIDEO_LINE = DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO;
