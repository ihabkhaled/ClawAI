import type {
  HighlightProbeClaims,
  HighlightProbeInput,
  HighlightSourceProbe,
} from '../types/highlight-media.types';

/** Provided by media under HIGHLIGHT_SOURCE_PROBE_PORT. Throws HighlightError(HIGHLIGHT_SOURCE_*). */
export type SourceProbePort = {
  /** A recorded video only: platform, canonical watch URL, identity, duration, title. */
  probe(input: HighlightProbeInput): Promise<HighlightSourceProbe>;
  /** The claims of a valid, unexpired token of this user, or null. */
  readProbeToken(token: string, userId: string): HighlightProbeClaims | null;
};
