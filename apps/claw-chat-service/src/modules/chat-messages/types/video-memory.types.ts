/** One described frame kept on an answer. */
export type StoredVideoFrame = { timestampMs: number; text: string };

/** The frames of one video, as saved in the answer's `metadata.videoObservations`. */
export type StoredVideoObservations = { fileId: string; frames: StoredVideoFrame[] };
