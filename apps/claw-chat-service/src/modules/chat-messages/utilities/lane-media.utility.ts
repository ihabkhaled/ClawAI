import { AsyncLocalStorage } from 'node:async_hooks';

import { MEDIA_LANE_TIMED_OUT_TEXT } from '../constants/media-tools.constants';
import { MediaGenerationState } from '../enums/media-generation-state.enum';
import { MediaKind } from '../enums/media-kind.enum';
import type { LlmResponse } from '../types/execution.types';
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

/** A picked image model answers with the id of the picture it started: the lane shows it as a card. */
export function withPictureCard(response: LlmResponse, prompt: string): LlmResponse {
  const id = response.imageGenerationId;
  return id === undefined || response.mediaGenerations !== undefined
    ? response
    : {
        ...response,
        mediaGenerations: [
          { kind: MediaKind.IMAGE, id, status: MediaGenerationState.IN_PROGRESS, prompt },
        ],
      };
}
