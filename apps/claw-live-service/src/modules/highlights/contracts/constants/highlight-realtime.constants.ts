// SSE transport, the same shape as Live's run event bus (Lua publish, replay list).

export const HIGHLIGHT_JOB_CHANNEL_PREFIX = 'claw:highlight:job:';
export const HIGHLIGHT_REPLAY_KEY_PREFIX = 'claw:highlight:replay:';
export const HIGHLIGHT_SEQUENCE_KEY_PREFIX = 'claw:highlight:seq:';
export const HIGHLIGHT_REPLAY_LIMIT = 500;
export const HIGHLIGHT_REPLAY_TTL_SECONDS = 21_600;
/** Largest serialized published event (the first snapshot frame is not published). */
export const HIGHLIGHT_EVENT_MAX_BYTES = 8192;
export const HIGHLIGHT_SSE_HEARTBEAT_MS = 15_000;
