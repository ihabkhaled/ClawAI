export const JOB_CONTENT_TYPE = 'application/vnd.claw.job';
// invariant(wire): the frame starts with the header length as an unsigned 32-bit big-endian number
export const FRAME_PREFIX_BYTES = 4;
// invariant(security): room for the longest legal entry list or 1000 output names; anything larger is hostile
export const MAX_HEADER_BYTES = 1_048_576;
// invariant(security): bounds the typed op list before any engine reads it
export const MAX_OPS = 16;
// invariant(security): bounds any list inside one op (page ranges, column numbers, entries)
export const MAX_OP_LIST_ITEMS = 10_000;
// invariant(security): free text is only a filter value, a language tag or an error parameter
export const MAX_OP_TEXT_LENGTH = 1024;
export const WORKER_JOBS_PATH = '/api/v1/jobs';
export const WORKER_HEALTH_PATH = '/api/v1/health';
// invariant(wire): the port callers and the health probe dial
export const WORKER_DEFAULT_PORT = 4023;
// invariant(security): longest user file name carried as a label
export const MAX_INPUT_NAME_LENGTH = 255;
// invariant(security): more settings than any engine has are not settings
export const MAX_SENT_SETTINGS = 100;
// invariant(security): longest setting key, passwordRef or locale tag
export const MAX_KEY_LENGTH = 64;
// invariant(security): a reply lists outputs, misses and notes; more of any is a broken worker
export const MAX_REPLY_ITEMS = 1000;
// invariant(security): longest time a caller may take to send one job's bytes over the internal network
export const REQUEST_TIMEOUT_MS = 120_000;
