import {
  RUNTIME_V2_ARABIC_ANNOUNCEMENT_PATTERNS,
  RUNTIME_V2_ARABIC_OFFER_PATTERN,
  RUNTIME_V2_ASK_PATTERN,
  RUNTIME_V2_AUTO_CONTINUE_READ_OPERATIONS,
  RUNTIME_V2_BARE_CONTINUE_QUESTIONS,
  RUNTIME_V2_BARE_CONTINUE_REQUESTS,
  RUNTIME_V2_CAPABILITY_CORRECTION_INSTRUCTION,
  RUNTIME_V2_CAPABILITY_DENIAL_PATTERNS,
  RUNTIME_V2_CLOSED_CODE_FENCE_PATTERN,
  RUNTIME_V2_CODE_SPAN_PATTERN,
  RUNTIME_V2_CONFIRM_REQUEST_PATTERN,
  RUNTIME_V2_CONTINUE_CORRECTION_INSTRUCTION,
  RUNTIME_V2_CONTINUE_QUESTION_PATTERNS,
  RUNTIME_V2_DIALECT_TOOL_CALL_MESSAGE,
  RUNTIME_V2_HOLLOW_COMPLETION_PATTERN,
  RUNTIME_V2_HOLLOW_COMPLETION_REMAINDER_CHARACTERS,
  RUNTIME_V2_INTENT_CORRECTION_ATTEMPTS,
  RUNTIME_V2_INTENT_CORRECTION_INSTRUCTION,
  RUNTIME_V2_MODEL_INSTRUCTION,
  RUNTIME_V2_NATIVE_NARRATION_INSTRUCTION,
  RUNTIME_V2_NO_TOOLS_INSTRUCTION,
  RUNTIME_V2_OFFER_PATTERN,
  RUNTIME_V2_OPENING_TOOL_REQUEST_PATTERN,
  RUNTIME_V2_REPAIR_INSTRUCTION,
  RUNTIME_V2_REPORT_LEAD_IN_PATTERNS,
  RUNTIME_V2_REPORT_OPENING_PATTERN,
  RUNTIME_V2_RISKY_ACTION_PATTERNS,
  RUNTIME_V2_TOOL_CALL_DIALECT_MARKERS,
  RUNTIME_V2_TOOL_CALL_TAG_PATTERN,
  RUNTIME_V2_TOOL_OBJECT_SCAN_LIMIT,
  RUNTIME_V2_TOOL_REQUEST_KEY_ALIASES,
  RUNTIME_V2_TRUNCATED_TOOL_CALL_MESSAGE,
  RUNTIME_V2_TRUNCATED_TOOL_REQUEST_AT_OPENING_PATTERN,
  RUNTIME_V2_TRUNCATED_TOOL_REQUEST_PATTERN,
  RUNTIME_V2_UNFULFILLED_INTENT_MAX_CHARACTERS,
  RUNTIME_V2_UNFULFILLED_INTENT_PATTERNS,
  RUNTIME_V2_UNFULFILLED_INTENT_TAIL_CHARACTERS,
  RUNTIME_V2_VENDOR_TOOL_MARKUP_PATTERN,
  runtimeV2ToolRequestSchema,
} from '../constants/runtime-v2-model-output.constants';
import { readWholeTextFence } from '../../../common/utilities/whole-text-fence.utility';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import type { RuntimeV2ModelOutput } from '../types/runtime-v2-model-output.types';
import {
  deferredCatalogInstruction,
  deferredMismatch,
  modelCatalogEntry,
  modelCatalogIdentity,
} from './runtime-v2-deferred-tools.utility';

export {
  RUNTIME_V2_CAPABILITY_CORRECTION_INSTRUCTION,
  RUNTIME_V2_CONTINUE_CORRECTION_INSTRUCTION,
  RUNTIME_V2_INTENT_CORRECTION_ATTEMPTS,
  RUNTIME_V2_INTENT_CORRECTION_INSTRUCTION,
  RUNTIME_V2_MODEL_INSTRUCTION,
  RUNTIME_V2_REPAIR_INSTRUCTION,
};
export type { RuntimeV2ModelOutput };

/**
 * The protocol and the tools the run admitted.
 *
 * `sentNatively` says the same request already carries every description and
 * input schema as native tools. The catalog is re-sent on every step, so
 * writing them out again cost thousands of tokens a step for nothing; what is
 * left is the exact names a request written as text must use.
 */
export function buildRuntimeV2ModelInstruction(
  definitions: readonly ToolDefinitionDto[],
  sentNatively = false,
): string {
  if (definitions.length === 0) return RUNTIME_V2_NO_TOOLS_INSTRUCTION;
  const deferred = deferredCatalogInstruction(definitions);
  return [
    RUNTIME_V2_MODEL_INSTRUCTION,
    sentNatively
      ? 'Use only a tool, version, operation, and targetId listed in this admitted catalog. The description and input schema of each are in the tools attached to this request:'
      : 'Use only a tool, version, operation, and targetId listed in this admitted catalog:',
    JSON.stringify(definitions.map(sentNatively ? modelCatalogIdentity : modelCatalogEntry)),
    ...(deferred === null ? [] : [deferred]),
    ...(sentNatively ? [RUNTIME_V2_NATIVE_NARRATION_INSTRUCTION] : []),
  ].join('\n');
}

export function isCapabilityDenial(content: string): boolean {
  const normalized = content.replaceAll(/\s+/gu, ' ').trim();
  return normalized.length === 0
    ? false
    : RUNTIME_V2_CAPABILITY_DENIAL_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * The model announced work and then ended its turn without requesting a tool.
 *
 * Observed repeatedly against a live workspace: "I'll explore the workspace to
 * understand its structure", "Let me start by discovering the workspace
 * structure", "Starting analysis now — first reading the top-level README".
 * Each was stored as the completed answer, so every multi-step task stopped
 * after one step while claiming success.
 *
 * The length bound is what keeps a genuine deliverable out of this path: an
 * announcement is short, and an answer that says "I'll list them here" carries
 * the list with it.
 */
export function isUnfulfilledIntent(content: string): boolean {
  return announcesWork(sentencesOwedByTheModel(content).join(' '));
}

/** The reply ends with a bare "shall I continue?" and names no destructive action: safe to answer for the user. */
export function asksToContinue(content: string): boolean {
  return !namesRiskyAction(content) && isBareContinue(sentencesOf(content).at(-1) ?? '');
}

/** The sentence's last clause, without its closing mark, is one of the bare phrases. */
function isBareContinue(sentence: string): boolean {
  const clause = (
    withoutDiacritics(sentence)
      .split(/[,;:—–،؛]| - /u)
      .at(-1) ?? ''
  )
    .trim()
    .toLowerCase();
  const phrase = clause.replace(/[?؟.!]$/u, '').trim();
  return /[?؟]$/u.test(clause)
    ? RUNTIME_V2_BARE_CONTINUE_QUESTIONS.has(phrase) ||
        RUNTIME_V2_BARE_CONTINUE_REQUESTS.has(phrase)
    : RUNTIME_V2_BARE_CONTINUE_REQUESTS.has(phrase);
}

/**
 * The reply asks for something only the user may answer: a question whose ending names a destructive or
 * out-of-scope action, or a "shall I continue ...?" that is more than the bare one. No correction may push past it.
 */
export function waitsForTheUser(content: string): boolean {
  const ending = withoutDiacritics(sentencesOf(content).slice(-2).join(' '));
  const asksToGoOn = RUNTIME_V2_CONTINUE_QUESTION_PATTERNS.some((pattern) => pattern.test(ending));
  return namesRiskyAction(content)
    ? asksToGoOn || /[?؟]\s*$/u.test(content) || RUNTIME_V2_CONFIRM_REQUEST_PATTERN.test(content)
    : asksToGoOn && !asksToContinue(content);
}

function namesRiskyAction(content: string): boolean {
  const text = withoutDiacritics(content);
  return RUNTIME_V2_RISKY_ACTION_PATTERNS.some((pattern) => pattern.test(text));
}

/** The call only reads: the one kind the reply to "shall I continue?" may make without the user. */
export function isAutoContinueRead(request: {
  readonly toolName: string;
  readonly operation: string;
  readonly arguments: Record<string, unknown>;
}): boolean {
  return (
    !('transaction' in request.arguments) &&
    (RUNTIME_V2_AUTO_CONTINUE_READ_OPERATIONS.get(request.toolName)?.has(request.operation) ??
      false)
  );
}

/** Whether the reply opens by reporting work as finished: "I created `src/a.ts`." */
export function reportsFinishedWork(content: string): boolean {
  const opening = RUNTIME_V2_REPORT_LEAD_IN_PATTERNS.reduce(
    (rest, leadIn) => rest.replace(leadIn, ''),
    content.trimStart(),
  );
  return RUNTIME_V2_REPORT_OPENING_PATTERN.test(opening);
}

/**
 * The same question once a tool has run in this run. A reply that opens with a report of finished work is
 * judged on its last sentence alone: "I created the file. Let me add the tests." is still owed work, while
 * "I created the file. I should mention …. It is untested." is an answer.
 */
export function isUnfulfilledIntentAfterTools(content: string): boolean {
  return reportsFinishedWork(content)
    ? announcesWork(sentencesOwedByTheModel(content).at(-1) ?? '')
    : isUnfulfilledIntent(content);
}

/** The reply's sentences without the offers that wait for the user's answer. */
function sentencesOwedByTheModel(content: string): string[] {
  const sentences = sentencesOf(content);
  return sentences.filter(
    (sentence, index) =>
      !RUNTIME_V2_OFFER_PATTERN.test(sentence) &&
      !RUNTIME_V2_ARABIC_OFFER_PATTERN.test(withoutDiacritics(sentence)) &&
      !RUNTIME_V2_ASK_PATTERN.test(sentences[index - 1] ?? ''),
  );
}

function sentencesOf(content: string): string[] {
  return content
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .split(/(?<=[.!?؟]) /u);
}

/** Arabic vowel marks are optional in writing, so patterns are matched without them. */
function withoutDiacritics(text: string): string {
  return text.replaceAll(/[\u064B-\u0652]/gu, '');
}

function announcesInArabic(normalized: string): boolean {
  const ending = withoutDiacritics(sentencesOf(normalized).slice(-2).join(' '));
  return RUNTIME_V2_ARABIC_ANNOUNCEMENT_PATTERNS.some((pattern) => pattern.test(ending));
}

function announcesWork(normalized: string): boolean {
  if (normalized.length === 0) return false;
  // The length bound alone let long narration through: a model that reasons for
  // two paragraphs and CLOSES with "Let me start with FIX 1" was over the cap,
  // so the guard never looked, and the run ended with the work undone. What
  // decides an announcement is how the reply ENDS, not how long it is — a real
  // answer does not finish by announcing its next action. So an over-length
  // reply is judged on its tail instead of being skipped.
  const inspected =
    normalized.length <= RUNTIME_V2_UNFULFILLED_INTENT_MAX_CHARACTERS
      ? normalized
      : normalized.slice(-RUNTIME_V2_UNFULFILLED_INTENT_TAIL_CHARACTERS);
  return (
    RUNTIME_V2_UNFULFILLED_INTENT_PATTERNS.some((pattern) => pattern.test(inspected)) ||
    announcesInArabic(inspected)
  );
}

/**
 * Whether a reply claims the work is done while saying nothing about it.
 *
 * Separate from `isUnfulfilledIntent`, which catches the opposite shape: a
 * model announcing what it is *about* to do. This catches a model asserting it
 * has *already* done it. A live round asked for a file to be created and the
 * model replied `DONE` having called no tool at all; the run recorded
 * `run.completed` and the workspace was empty, which is the silent stop in its
 * most convincing form — the answer looks like success.
 *
 * Only meaningful before any tool has run. After a tool call, "done" is an
 * ordinary and usually true thing to say, so the caller gates on the first
 * turn rather than this predicate trying to know.
 *
 * The remainder test is what keeps real answers out: a reply that explains
 * itself — "Done. The file already contained the value." — has content after
 * the claim and is left alone.
 */
export function isHollowCompletion(content: string): boolean {
  const normalized = content.replaceAll(/\s+/gu, ' ').trim();
  if (normalized.length === 0) return false;
  const match = RUNTIME_V2_HOLLOW_COMPLETION_PATTERN.exec(normalized);
  if (match === null) return false;
  const remainder = normalized
    .slice(match[0].length)
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return remainder.length <= RUNTIME_V2_HOLLOW_COMPLETION_REMAINDER_CHARACTERS;
}

/**
 * Returns the JSON text that could carry a tool request, or null when the reply
 * is plainly an answer.
 *
 * A fence only qualifies when it is untagged or tagged `json`. This matters
 * most for a CODING agent: answers routinely open with ```bash, ```ts or
 * ```python, and treating every fence as a candidate meant the raw markdown was
 * handed to JSON.parse, which threw `Unexpected token 'b', "bash` and failed
 * the whole run. A fenced shell snippet is an answer, not a malformed tool
 * request, and must not be routed through the repair path.
 */
function jsonCandidate(content: string): string | null {
  const trimmed = content.trim();
  // A linear read of the reply as one whole fence (2026-11-29): the regex it
  // replaced re-scanned whitespace runs and took ~17 s on a 200,000-char reply.
  const fenced = readWholeTextFence(trimmed);
  if (fenced !== null) {
    const language = fenced.language.toLowerCase();
    if (language !== '' && language !== 'json') return null;
    const body = fenced.body.trim();
    return body.startsWith('{') ? body : null;
  }
  if (trimmed.startsWith('{')) return trimmed;
  // A model that has read its own transcript sometimes labels the object it
  // emits — `Tool request: {"kind":"tool",…}` — and qwen3.5 did exactly that
  // with an otherwise perfect request, which was then shown to the user as the
  // answer because the text did not begin with a brace. Scanning is safe
  // because the `kind: "tool"` discriminator below is what actually decides:
  // an object without it is still treated as an answer.
  const brace = trimmed.indexOf('{');
  return brace === -1 ? null : trimmed.slice(brace);
}

/**
 * Extracts the first complete top-level JSON object from a candidate string.
 *
 * Models routinely answer a multi-part question with several tool requests
 * concatenated — `{…} {…} {…}` — because nothing in the instruction says one
 * per turn. `JSON.parse` rejects that outright, the reply fell through to the
 * "this is a final answer" branch, and the raw JSON was streamed to the user as
 * the assistant's response. Asking for context on a workspace answered with a
 * wall of tool JSON and did no work at all.
 *
 * The protocol carries one invocation per turn, so the first request is taken
 * and the rest are dropped: the loop asks again with the result in hand, and
 * the model reissues whatever it still needs. Brace matching honours string
 * literals and escapes so a brace inside an argument value cannot end the scan
 * early.
 */
function firstJsonObject(text: string): string | null {
  if (!text.startsWith('{')) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(0, index + 1);
    }
  }
  return null;
}

function isToolRequestAttempt(document: unknown): boolean {
  return (
    document !== null &&
    typeof document === 'object' &&
    !Array.isArray(document) &&
    (document as Record<string, unknown>)['kind'] === 'tool'
  );
}

/**
 * The model announced a tool call in its own dialect instead of the protocol's.
 *
 * Raising sends the turn to the repair loop, which asks for one valid protocol
 * object. The alternative — what happened before — is that the dialect text is
 * treated as the answer and shown to the user, so the run ends having done
 * nothing while displaying raw tool syntax.
 */
function assertNotBrokenToolRequest(content: string): void {
  if (RUNTIME_V2_OPENING_TOOL_REQUEST_PATTERN.test(content.trim())) {
    throw new Error(RUNTIME_V2_DIALECT_TOOL_CALL_MESSAGE);
  }
}

function assertNotDialectToolCall(content: string): void {
  const normalized = content.toLowerCase();
  if (
    RUNTIME_V2_TOOL_CALL_DIALECT_MARKERS.some((marker) => normalized.includes(marker)) ||
    RUNTIME_V2_TOOL_CALL_TAG_PATTERN.test(content) ||
    RUNTIME_V2_VENDOR_TOOL_MARKUP_PATTERN.test(content.replaceAll(RUNTIME_V2_CODE_SPAN_PATTERN, ''))
  ) {
    throw new Error(RUNTIME_V2_DIALECT_TOOL_CALL_MESSAGE);
  }
  // A reply that opens with the protocol's own discriminator and then fails to
  // parse is a tool request that did not survive, not an answer. glm-5.2 sent
  // one whose object never closed, and half a tool request was shown to the
  // user as the assistant's response.
  //
  // The discriminator appearing somewhere is NOT that signal. A finished
  // answer routinely discusses the protocol, quotes it in backticks or shows a
  // complete example, and asking only whether the key appears sent those
  // answers into the repair loop as a request that "did not finish", ending
  // the run UNREPAIRABLE. So the reply is read the way it is written: code
  // spans and closed fences are quotation, and what is left counts only when an
  // object opens on the discriminator and never closes, or the whole reply is
  // itself an object that never closes.
  if (isTruncatedToolRequestAttempt(withoutQuotedCode(content))) {
    throw new Error(RUNTIME_V2_TRUNCATED_TOOL_CALL_MESSAGE);
  }
}

/**
 * Removes the parts of a reply that quote code rather than make a request:
 * inline backtick spans and fenced blocks that are opened AND closed.
 *
 * An unclosed fence is deliberately kept — a model that opened a fence to hold
 * its request and ran out of output is still cut off, and dropping the rest of
 * the reply would hide the very object the guard looks for.
 */
function withoutQuotedCode(content: string): string {
  return content
    .replaceAll(RUNTIME_V2_CODE_SPAN_PATTERN, ' ')
    .replaceAll(RUNTIME_V2_CLOSED_CODE_FENCE_PATTERN, ' ');
}

/**
 * Whether a reply is a tool OBJECT that starts and never closes.
 *
 * Two shapes count, and both need the discriminator at the opening brace so a
 * model that writes prose starting with another JSON object is still answered:
 * the reply is one unfinished object, or narration precedes an unfinished
 * object that opens on the discriminator directly.
 */
function isTruncatedToolRequestAttempt(content: string): boolean {
  const trimmed = content.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.startsWith('{')) {
    return RUNTIME_V2_TRUNCATED_TOOL_REQUEST_PATTERN.test(trimmed) && !hasBalancedObject(trimmed);
  }
  const opening = RUNTIME_V2_TRUNCATED_TOOL_REQUEST_AT_OPENING_PATTERN.exec(trimmed);
  // A closed object that failed to parse is a malformed request, not a cut-off
  // one, and keeps the single repair an invalid body gets.
  return opening !== null && firstJsonObject(trimmed.slice(opening.index)) === null;
}

function hasBalancedObject(text: string): boolean {
  return firstJsonObject(text) !== null;
}

/**
 * Escapes control characters a model left raw inside a JSON string.
 *
 * Writing a file means putting source code in a JSON string, and models
 * routinely emit the newlines in that code literally instead of as `\n`. JSON
 * forbids a raw control character inside a string, so `JSON.parse` rejects the
 * whole document and a request that was otherwise perfect — right tool, right
 * operation, right transaction shape — was reported as a tool object the model
 * "did not finish". kimi-k2.7-code lost a schema edit to exactly that.
 *
 * Only characters INSIDE a string literal are touched, and only ones that are
 * illegal there, so a document that already parses is never altered and no
 * structural character can be introduced.
 */
export function repairUnescapedControlCharacters(text: string): string {
  const escapes: ReadonlyMap<string, string> = new Map([
    ['\n', '\\n'],
    ['\r', '\\r'],
    ['\t', '\\t'],
    ['\b', '\\b'],
    ['\f', '\\f'],
  ]);
  let output = '';
  let insideString = false;
  let escaped = false;
  for (const character of text) {
    if (escaped) {
      output += character;
      escaped = false;
      continue;
    }
    if (character === '\\') {
      output += character;
      escaped = true;
      continue;
    }
    if (character === '"') {
      insideString = !insideString;
      output += character;
      continue;
    }
    if (insideString) {
      const replacement = escapes.get(character);
      if (replacement !== undefined) {
        output += replacement;
        continue;
      }
      const code = character.codePointAt(0) ?? 0;
      if (code < 0x20) {
        output += `\\u${code.toString(16).padStart(4, '0')}`;
        continue;
      }
    }
    output += character;
  }
  return output;
}

/** Restores the missing `toolName` key in an observed model dialect. */
function repairBareToolNameKey(text: string): string {
  return text.replace(
    /^(\s*\{\s*"kind"\s*:\s*"tool"\s*,\s*)"([^"]+)"(?=\s*,\s*"toolVersion"\s*:)/u,
    '$1"toolName":"$2"',
  );
}

/** Parses JSON, retrying with narrowly observed model defects repaired. */
function parseJsonAllowingRawControls(text: string): { readonly value: unknown } | null {
  try {
    return { value: JSON.parse(text) };
  } catch {
    // Fall through to the repair below.
  }
  try {
    return {
      value: JSON.parse(repairBareToolNameKey(repairUnescapedControlCharacters(text))),
    };
  } catch {
    return null;
  }
}

/**
 * Finds the tool object when the reply also contains prose.
 *
 * `jsonCandidate` slices from the FIRST brace in the reply. Once a model starts
 * explaining itself — "I'll add the method { ... }" — or writes code around its
 * request, that first brace belongs to the prose, the slice is unbalanced, and a
 * perfectly good tool request is reported as an object the model "did not
 * finish". Every brace is tried instead, and the first balanced object that
 * actually declares `kind: "tool"` wins. Bounded so a long reply cannot turn
 * into a quadratic scan.
 */
function findToolRequestDocument(text: string): { readonly value: unknown } | null {
  let from = 0;
  for (let attempt = 0; attempt < RUNTIME_V2_TOOL_OBJECT_SCAN_LIMIT; attempt += 1) {
    const brace = text.indexOf('{', from);
    if (brace < 0) return null;
    const object = firstJsonObject(text.slice(brace));
    if (object !== null) {
      const decoded = parseJsonAllowingRawControls(object);
      if (decoded !== null && isToolRequestAttempt(decoded.value)) return decoded;
    }
    from = brace + 1;
  }
  return null;
}

export function parseRuntimeV2ModelOutput(
  content: string,
  definitions?: readonly ToolDefinitionDto[],
): RuntimeV2ModelOutput {
  const candidate = jsonCandidate(content);
  if (candidate === null) {
    assertNotDialectToolCall(content);
    return { kind: 'final', content };
  }

  let document: unknown;
  const decoded = parseJsonAllowingRawControls(candidate);
  if (decoded !== null) {
    document = decoded.value;
  } else {
    // Not one JSON document. It may still be several concatenated tool
    // requests, which is the common shape when the model plans a multi-part
    // task, so retry against the first complete object before giving up.
    const first = firstJsonObject(candidate);
    const decodedFirst = first === null ? null : parseJsonAllowingRawControls(first);
    // The first brace may have belonged to prose rather than to the request.
    const scanned = decodedFirst ?? findToolRequestDocument(content);
    if (scanned === null) {
      // Looked like JSON and is not. That is prose or code the model happened
      // to start with a brace, not an attempt at a tool request, so it is
      // answered rather than repaired.
      assertNotDialectToolCall(content);
      assertNotBrokenToolRequest(content);
      return { kind: 'final', content };
    }
    document = scanned.value;
  }

  // `kind: "tool"` is the schema's discriminator, so it is also the only honest
  // signal that the model was ATTEMPTING a tool request. A model asked to
  // produce a JSON config answers with a perfectly good JSON object that has no
  // `kind` — that is an answer, and sending it to the repair loop would fail a
  // correct response.
  if (!isToolRequestAttempt(document)) {
    // A parseable object that is not a tool request can still be prose the
    // model wrote around one, so look for a real request before answering.
    const embedded = findToolRequestDocument(content);
    if (embedded === null) {
      assertNotDialectToolCall(content);
      return { kind: 'final', content };
    }
    document = embedded.value;
  }

  // Past this point the model declared a tool request, so a schema failure is a
  // genuinely malformed one and still raises for the repair loop — but not
  // before the right value under a known wrong name has been put where the
  // schema expects it.
  const parsed = runtimeV2ToolRequestSchema.safeParse(withCanonicalToolKeys(document, definitions));
  if (!parsed.success) throw parsed.error;
  if (definitions !== undefined) assertAdmittedTool(parsed.data, definitions);
  return parsed.data;
}

/**
 * Renames the aliases in `RUNTIME_V2_TOOL_REQUEST_KEY_ALIASES` to the key the
 * protocol uses. For an admitted tool whose strict input schema cannot own a
 * `targetId` argument, it also lifts the observed legacy nested value into the
 * required outer field and removes that duplicate from strict tool input.
 *
 * A canonical key the model already supplied always wins, so a request carrying
 * both `toolVersion` and `version` keeps `toolVersion` and drops the alias
 * rather than letting the order of keys decide. Conflicting outer and nested
 * authority rejects instead of choosing one. A non-object is handed back
 * untouched for the schema to reject.
 */
export function withCanonicalToolKeys(
  document: unknown,
  definitions?: readonly ToolDefinitionDto[],
): unknown {
  if (!isRecord(document)) return document;
  const canonicalEntries: [string, unknown][] = [];
  for (const [key, value] of Object.entries(document)) {
    const alias = Object.entries(RUNTIME_V2_TOOL_REQUEST_KEY_ALIASES).find(
      ([candidate]) => candidate === key,
    )?.[1];
    if (alias === undefined) {
      canonicalEntries.push([key, value]);
      continue;
    }
    if (!Object.hasOwn(document, alias)) {
      canonicalEntries.push([alias, value]);
    }
  }
  return withCanonicalNestedTarget(Object.fromEntries(canonicalEntries), definitions);
}

function withCanonicalNestedTarget(
  canonical: Record<string, unknown>,
  definitions?: readonly ToolDefinitionDto[],
): Record<string, unknown> {
  const argumentsValue = canonical['arguments'];
  if (
    !isRecord(argumentsValue) ||
    !Object.hasOwn(argumentsValue, 'targetId') ||
    !canLiftNestedTarget(canonical, definitions)
  ) {
    return canonical;
  }
  const nestedTarget = argumentsValue['targetId'];
  if (Object.hasOwn(canonical, 'targetId') && canonical['targetId'] !== nestedTarget) {
    throw new Error('Model supplied conflicting targetId values');
  }
  return {
    ...canonical,
    arguments: withoutNestedTarget(argumentsValue),
    targetId: nestedTarget,
  };
}

function canLiftNestedTarget(
  canonical: Record<string, unknown>,
  definitions?: readonly ToolDefinitionDto[],
): boolean {
  if (definitions === undefined) return false;
  const toolName = canonical['toolName'];
  const toolVersion = canonical['toolVersion'];
  const definition = definitions.find(
    (candidate) => candidate.name === toolName && candidate.version === toolVersion,
  );
  if (definition === undefined) return false;
  const schema = definition.inputSchema;
  const properties = schema['properties'];
  return (
    schema['type'] === 'object' &&
    schema['additionalProperties'] === false &&
    Object.keys(schema).every(isSupportedObjectSchemaKeyword) &&
    isRecord(properties) &&
    !Object.hasOwn(properties, 'targetId')
  );
}

function isSupportedObjectSchemaKeyword(key: string): boolean {
  switch (key) {
    case 'additionalProperties':
    case 'description':
    case 'enum':
    case 'maxProperties':
    case 'minProperties':
    case 'properties':
    case 'required':
    case 'type':
      return true;
    default:
      return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withoutNestedTarget(argumentsValue: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(argumentsValue).filter(([key]) => key !== 'targetId'));
}

export function assertAdmittedTool(
  output: Extract<RuntimeV2ModelOutput, { readonly kind: 'tool' }>,
  definitions: readonly ToolDefinitionDto[],
): void {
  const reason = catalogMismatch(output, definitions);
  if (reason !== null) {
    // Quoted verbatim into the repair turn, so it must say WHICH check failed
    // and what would pass. It used to be one sentence for three different
    // mistakes — unknown tool or version, an operation the tool lacks, a
    // target it refuses — and a model told only "outside the catalog" could
    // not tell which it had made. Measured live: kimi-k3's corrected attempt
    // was our own error sentence, echoed back, and the run failed.
    throw new Error(`Model requested a tool outside the admitted tool catalog: ${reason}`);
  }
}

/** What is wrong with a tool request, in terms a model can act on; null if nothing. */
function catalogMismatch(
  output: Extract<RuntimeV2ModelOutput, { readonly kind: 'tool' }>,
  definitions: readonly ToolDefinitionDto[],
): string | null {
  const sameName = definitions.filter((candidate) => candidate.name === output.toolName);
  if (sameName.length === 0) {
    const names = [...new Set(definitions.map((candidate) => candidate.name))].join(', ');
    return `there is no tool "${output.toolName}". Tools: ${names}.`;
  }
  const definition = sameName.find((candidate) => candidate.version === output.toolVersion);
  if (definition === undefined) {
    const versions = sameName.map((candidate) => candidate.version).join(', ');
    return `"${output.toolName}" has no version "${output.toolVersion}". Use toolVersion ${versions}.`;
  }
  const deferred = deferredMismatch(definition);
  if (deferred !== null) return deferred;
  if (!definition.operations.includes(output.operation)) {
    return `"${output.toolName}" has no operation "${output.operation}". Operations: ${definition.operations.join(', ')}.`;
  }
  return definition.targetIds.includes(output.targetId)
    ? null
    : `"${output.toolName}" does not accept targetId "${output.targetId}". Use targetId ${definition.targetIds.join(', ')}.`;
}
