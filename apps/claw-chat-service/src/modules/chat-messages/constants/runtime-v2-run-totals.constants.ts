// What a whole coding-agent run used, kept per run so the final answer can say it.
//
// An agent run is many model calls. The stored answer carries the LAST call's
// input tokens (the size of the model's window at the end), which on its own
// reads as a tenth of what the run really sent. Each paid call writes one record
// here, and the finishing turn adds them up - from Redis, not from memory, so a
// run that moves between chat-service replicas keeps every step.

/** Suffix of the per-run Redis hash that holds one record per model call. */
export const RUNTIME_V2_STEPS_KEY_SUFFIX = 'steps';

/** The first turn of a run has no result to name it; every later turn is named by its result. */
export const RUNTIME_V2_FIRST_TURN_STEP_KEY = 'first';

/** A run of one model call has nothing to add: its last step is the whole run. */
// invariant(math): a sum over one step is that step; totals mean something from two on.
export const RUNTIME_V2_TOTALS_MIN_STEPS = 2;

// Writes one step. Same field, same value: a result delivered twice writes the
// field it wrote the first time, so nothing is counted twice.
// ARGV: field, record, ttlMilliseconds.
export const RUNTIME_V2_RECORD_STEP_SCRIPT = `-- runtime-v2:record-step
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 'OK'
`;

export const RUNTIME_V2_READ_STEPS_SCRIPT = `-- runtime-v2:read-steps
return redis.call('HGETALL', KEYS[1])
`;
