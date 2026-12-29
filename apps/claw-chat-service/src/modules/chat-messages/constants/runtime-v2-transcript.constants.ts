// Neither the model's tool REQUEST nor the tool RESULT was ever persisted, so
// the conversation a continuation turn saw was the user's prompt and nothing
// else. With no record of its own actions the model re-planned from scratch
// every turn and reissued calls it had already made — one run got its answer on
// calls 1 and 2, then repeated the identical pair seven more times until the
// tool budget died and the user got no answer at all.
//
// Persisting both sides turns the thread into the ordinary agent transcript the
// model expects: user → assistant(tool request) → tool(result) → …

// A tool result is bounded twice, both by admin settings (rule 76):
// `chat.agentToolResultMaxChars` caps the stored copy of one result, and
// `chat.agentToolResultsWindowPercent` / `chat.agentToolResultsMaxTokens` cap
// what all stored results together take of the answering model's window.
export const RUNTIME_V2_TRANSCRIPT_TRUNCATION_NOTICE = '…[result truncated in transcript]';

// The floor a string leaf is never clipped below.
//
// `sha256:` plus 64 hex digits is 71 characters, and `patch` cannot write a file
// back without that hash. Clipping is per leaf, never a slice of the serialised
// document, so hash, path, status and counts survive whole. A longer string
// keeps its head and its tail: a test log ends with the failures.
export const RUNTIME_V2_TRANSCRIPT_IDENTITY_CHARACTERS = 96;

// Context budget for an agent continuation, in tokens.
//
// The default is 4096, and the assembler truncates the whole prompt to
// budget x 4 characters by splicing out the middle. A tool trail pushed the
// prompt far past 16 KB, so the splice removed part of the instruction and the
// question, and the provider answered with nothing at all -- surfacing as
// CLOUD_PROVIDER_EMPTY_RESPONSE and a dead run. An agent turn legitimately
// carries its whole working trail, so it gets a budget sized for one.
//
// Raised with the retained trail above: 200 entries of up to 400 characters is
// roughly 30k tokens of transcript before the instruction, the tool catalog and
// the pinned user message are added. 32k left no room for them and the splice
// would have eaten the instruction again. Every model this lane targets carries
// a window far larger than this.
export const RUNTIME_V2_CONTEXT_TOKEN_BUDGET = 96_000;

// Output budget for one agent turn, in tokens.
//
// An agent turn produces one small tool object or a final answer, and the tool
// object is the largest of the two only when it carries a file's contents. The
// cloud lane had no explicit cap here, so it fell back to the defensive default
// meant for single-shot chat: reserve `ctx - prompt - 256` for the answer,
// which came to roughly 26,000 tokens. Reserving almost the whole window for
// output leaves nothing for the prompt, and around the tenth tool step Ollama
// stopped generating altogether — answering in under a second with
// `done_reason: load`, `eval_count: 0` and, decisively, `prompt_eval_count: 0`:
// it never evaluated a prompt at all. A turn is bounded here instead, which is
// both generous for what a turn emits and honest about what the window holds.
//
// Raised once the agent started mutating files. A turn that only reads emits a
// tiny object, but a `patch` carries the exact text being replaced AND its
// replacement, and a `create` carries a whole file — with JSON escaping on top.
// At 8_192 those turns were cut off mid-object, which surfaced as the model
// "starting a tool object and not finishing it" and ended runs that were
// otherwise doing the right thing. Still far below the context budget above, so
// the prompt keeps its room.
// Raised a second time, from 16_384, when the same failure returned: a model
// writing a unit test in one `create` was cut off mid-`operations` twice and
// the run ended UNREPAIRABLE. A test file with real comments is a few thousand
// tokens before escaping, and the turn also carries reasoning, so 16_384 left
// no margin. The ceiling is not the whole answer — the truncation message now
// tells the model to write shorter and append — but a `create` that cannot fit
// an ordinary source file is a limit set below the job.
export const RUNTIME_V2_MAX_OUTPUT_TOKENS = 32_768;

/**
 * How much of the window an agent turn reserves for its own answer.
 *
 * A coding-agent turn is a tool call and a sentence, not an essay. The loop
 * used to hand the context budget (96,000) in as the *requested output*
 * length, which `resolveModelTokenBudget` clamps to the ceiling — so every
 * turn reserved 32,768 tokens for an answer of a few hundred, and on a
 * 32k-window model that took half the window away from history, memories and
 * attachments. The value is deliberately generous for a tool call and small
 * against any window worth using.
 */
export const RUNTIME_V2_OUTPUT_RESERVE_TOKENS = 8_192;
