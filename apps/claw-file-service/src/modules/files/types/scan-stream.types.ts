import type { ScanStreamMediaClass } from '../../../common/enums/scan-stream-media-class.enum';

/** A scan-stream request, validated: how many bytes it will send and what they claim to be. */
export type ScanStreamParams = {
  declaredBytes: number;
  mediaClass: ScanStreamMediaClass;
};

/** What the media stream checks need beyond the stream itself. */
export type MediaStreamCheckOptions = ScanStreamParams & {
  /** Aborts everything (the deadline, or the sender leaving). */
  signal: AbortSignal;
};
