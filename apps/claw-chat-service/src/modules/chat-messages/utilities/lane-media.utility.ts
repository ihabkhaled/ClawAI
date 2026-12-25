import { AsyncLocalStorage } from 'node:async_hooks';

import { MEDIA_LANE_TIMED_OUT_TEXT } from '../constants/media-tools.constants';
import type { MediaGenerationRef } from '../types/media-tools.types';
import type { ParallelModelResponse } from '../types/parallel.types';

/** What the current Compare lane has made so far, readable after its deadline abandoned its work. */
const laneMedia = new AsyncLocalStorage<MediaGenerationRef[]>();

export function runCollectingMedia<T>(into: MediaGenerationRef[], work: () => T): T {
  return laneMedia.run(into, work);
}

export function noteMadeMedia(refs: readonly MediaGenerationRef[]): void {
  const made = laneMedia.getStore();
  made?.push(...refs.filter((ref) => made.every((known) => known.id !== ref.id)));
}

/** A lane that ran out of time keeps the cards of what it had already made, marked as out of time. */
export function keepLaneMedia(
  response: ParallelModelResponse,
  made: readonly MediaGenerationRef[],
): ParallelModelResponse {
  return made.length === 0
    ? response
    : { ...response, content: MEDIA_LANE_TIMED_OUT_TEXT, mediaGenerations: [...made] };
}
