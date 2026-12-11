import type { StoredVideoObservations } from './video-memory.types';
import type { DerivedImageObservation } from './vision-helper.types';

/** One image's helper description, as saved in the answer's `metadata.imageObservations`. */
export type StoredImageObservation = DerivedImageObservation;

/** What an answer keeps about the turn's attachments, so a later turn still knows (rules/42 item 26). */
export type AttachmentMemoryPart = {
  videoObservations?: StoredVideoObservations[];
  imageObservations?: StoredImageObservation[];
};
