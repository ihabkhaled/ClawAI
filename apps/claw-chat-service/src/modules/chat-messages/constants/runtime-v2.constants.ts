import { MESSAGE_CONTENT_MAX_CHARS } from './message-content.constants';

export const RUNTIME_V2_SCHEMA_VERSION = '2.0';
// Leading character is alphanumeric, not alpha-only.
//
// The extension generates `clientRequestId` with `randomUUID()`, and a UUIDv4
// begins with a random hex character — 10 of the 16 possibilities are digits.
// Requiring a leading LETTER therefore rejected roughly 62% of agent runs at
// admission with "Invalid string: must match pattern", which read as an
// intermittent backend fault rather than a contract mismatch.
//
// Widening is strictly backward compatible: every id that matched before still
// matches. The leading-letter rule carried no security weight — the charset and
// length bounds are what stop pathological ids, and both are unchanged.
export const RUNTIME_V2_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/u;
export const RUNTIME_V2_SHA256_PATTERN = /^sha256:[a-f0-9]{64}$/u;
export const RUNTIME_V2_TOOL_NAME_PATTERN = /^[a-z][a-z0-9_.-]+$/u;
export const RUNTIME_V2_OPERATION_PATTERN = /^[a-z][a-z0-9_.-]*$/u;
export const RUNTIME_V2_ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,79}$/u;
export const RUNTIME_V2_EVENT_TYPE_PATTERN = /^[a-z][a-z0-9-]{0,58}\.[a-z][a-z0-9.-]{0,58}$/u;
export const RUNTIME_V2_REDIS_PREFIX = 'chat:runtime:v2:{runtime-v2}';
// Deep enough for the real registered tool catalog, with headroom.
//
// 8 was set without validating it against the catalog the extension actually
// ships, and `runtime.agents` needs 10: its inputSchema nests
// graph -> properties -> tasks -> items -> properties -> modelPolicy ->
// properties -> allowedProviders -> items -> maxLength. Admission rejected the
// whole start request with `toolDefinitions.13.inputSchema.properties:
// Invalid input`, which named the index but not the reason — every agent run
// died there.
//
// This is a nesting guard against pathological payloads, not a design budget,
// so it only has to be comfortably above what legitimate schemas require. 12
// clears the deepest real schema by two levels; the entry, key, string and
// byte caps continue to do the actual bounding work.
export const RUNTIME_V2_JSON_DEPTH = 12;
export const RUNTIME_V2_JSON_ENTRIES = 100;
// Arrays carry file bodies: `workspace.files` sends a source file as one
// `contentLines` entry per line. Sharing the 100-item object-entry cap made
// every file over 100 lines unwritable, and the resulting ZodError surfaced as
// an opaque 500 that killed the whole run. Line count is bounded here only to
// stop a pathological payload; RUNTIME_V2_ARGUMENT_BYTES remains the real
// budget, and 4,000 lines of ordinary source already exceeds it.
export const RUNTIME_V2_JSON_ARRAY_ITEMS = 4_000;
export const RUNTIME_V2_JSON_KEY_CHARACTERS = 120;
export const RUNTIME_V2_JSON_STRING_CHARACTERS = 65_536;
// invariant(security): the hard ceiling of a run's prompt. It is the inline limit of a chat message
// (`MESSAGE_CONTENT_MAX_CHARS`) plus room for the instructions the client puts around the request, so a
// request that fits an ordinary send fits a run. The model window and the plan's input limit still apply.
export const RUNTIME_V2_PROMPT_CHARS = MESSAGE_CONTENT_MAX_CHARS + 32_768;
export const RUNTIME_V2_STEERING_BYTES = 32_768;
// invariant(security): the hard ceiling of the optional workspace-context field on a run start. The schema refuses
// anything larger before the live setting (`chat.runtimeV2WorkspaceContextMaxBytes`) is read, so no setting value
// can ever admit more than this; it equals the setting's own maximum. Untrusted client text must stay bounded.
export const RUNTIME_V2_WORKSPACE_CONTEXT_CEILING_BYTES = 1_048_576;
// invariant(wire): the longest research provider id, the same 64 the ordinary message route accepts.
export const RUNTIME_V2_RESEARCH_PROVIDER_ID_MAX = 64;
// invariant(wire): the longest client intent label, the same 20,000 the ordinary message route accepts.
export const RUNTIME_V2_CLIENT_INTENT_MAX = 20_000;
export const RUNTIME_V2_ARGUMENT_BYTES = 262_144;
export const RUNTIME_V2_TOOL_CATALOG_BYTES = 2_097_152;
export const RUNTIME_V2_TOOL_CATALOG_ENTRIES = 256;
export const RUNTIME_V2_RESULT_BYTES = 1_048_576;
export const RUNTIME_V2_ERROR_DETAIL_BYTES = 32_768;
export const RUNTIME_V2_MAX_CURSOR = 9_007_199_254_740_991;

export const RUNTIME_V2_RISK_CLASSES = [
  'inspect',
  'workspace-write',
  'external-write',
  'network',
  'process',
  'git-mutate',
  'container-mutate',
  'database-read',
  'database-write',
  'browser',
  'elevation',
  'publish',
  'destructive',
] as const;

export const RUNTIME_V2_RESULT_STATUSES = [
  'succeeded',
  'failed',
  'denied',
  'cancelled',
  'timed-out',
] as const;

/**
 * How many attachments one agent run may carry.
 *
 * The same ceiling ordinary chat uses. It exists because every id is looked up
 * and its extracted text assembled into the prompt, so an unbounded list is an
 * unbounded context cost decided by the client.
 */
export const RUNTIME_V2_MAX_FILE_IDS = 10;

// invariant(security): the risk classes a read-only run may use. `inspect` reads the workspace and `database-read`
// reads a database; every other class (workspace-write, external-write, network, process, git-mutate, database-write,
// browser, elevation, publish, destructive) can change something or leave the machine, so read-only refuses it. A
// definition qualifies only when EVERY class it declares is in this list. Adding a class here widens what a read-only
// run can do, so it needs a security review, never a setting.
export const RUNTIME_V2_READ_ONLY_RISK_CLASSES: readonly (typeof RUNTIME_V2_RISK_CLASSES)[number][] =
  ['inspect', 'database-read'];

// invariant(security): the untrusted workspace context may take at most this share of the input room the model window leaves
// after the answer's reserve; the rest stays for the task, the tool trail and the system prompt. A design ratio, not
// a business number: it only decides how a context too large for the window is cut.
export const RUNTIME_V2_WORKSPACE_CONTEXT_WINDOW_SHARE = 0.5;
