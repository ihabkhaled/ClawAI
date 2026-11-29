import { HIGHLIGHT_SSE_HEARTBEAT_MS } from '../../contracts/constants/highlight-realtime.constants';
import type { HighlightSseTimings } from '../types/highlight-realtime.types';

/** Injection token of the stream's timers (specs shorten them). */
export const HIGHLIGHT_SSE_TIMINGS = Symbol('HIGHLIGHT_SSE_TIMINGS');

export const HIGHLIGHT_SSE_DEFAULT_TIMINGS: HighlightSseTimings = {
  heartbeatMs: HIGHLIGHT_SSE_HEARTBEAT_MS,
  /** How often an open stream re-reads that the job still exists and is still the viewer's. */
  recheckMs: 10_000,
};

/** Open streams one user may hold on one replica; each costs a database read per recheck. */
export const HIGHLIGHT_SSE_MAX_STREAMS_PER_USER = 10;

/**
 * Room the publish script needs in a frame for `"id":"<jobId>:<seq>","seq":<seq>,`, on top of the
 * job id itself.
 */
export const HIGHLIGHT_ENVELOPE_ID_BYTES = 64;

export const HIGHLIGHT_SSE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
  'X-Content-Type-Options': 'nosniff',
};
