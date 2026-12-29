import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import {
  RUNTIME_V2_TRANSCRIPT_IDENTITY_CHARACTERS,
  RUNTIME_V2_TRANSCRIPT_TRUNCATION_NOTICE,
} from '../constants/runtime-v2-transcript.constants';
import type { RuntimeResultDto, ToolInvocationDto } from '../dto/runtime-v2.dto';
import type { RuntimeV2JsonValue, RuntimeV2TranscriptClipStep } from '../types/runtime-v2.types';

/**
 * The transcript line recording a tool the model asked for, in the exact wire
 * shape the protocol requires it to emit.
 *
 * It used to read `Tool request: workspace.files/list {…}`. The model reads its
 * own history to decide what a request looks like, so it imitated that prose —
 * and prose is parsed as a final answer, which put the line
 * `Tool request: workspace.files/list {"rootKey":"workspace-1","path":"src"}`
 * in front of the user as the response and ended the task. Recording the same
 * JSON object the instruction demands makes imitation produce a valid request
 * instead of a wrong one.
 *
 * The arguments stay included because "I already listed apps/" is only useful
 * when the arguments are visible; without them a repeated call looks new.
 */
export function buildRuntimeV2ToolRequestRecord(invocation: ToolInvocationDto): string {
  return JSON.stringify({
    kind: 'tool',
    toolName: invocation.toolName,
    toolVersion: invocation.toolVersion,
    operation: invocation.operation,
    arguments: invocation.arguments,
    targetId: invocation.targetId,
  });
}

/**
 * The transcript line recording what a tool returned.
 *
 * It follows the request it answers and is stored under the tool role, so the
 * adjacency and the role carry the meaning — a prose label adds nothing and
 * costs something. glm-5.2 answered a request with the literal text
 * `Tool result: {"status":"succeeded",…}`: having been shown a labelled result
 * it produced a labelled result, and that was rendered to the user as the
 * answer. Both halves of the trail are now the bare documents they describe.
 *
 * Over-budget results are shortened by clipping their bulky LEAVES, never by
 * slicing the serialised document: a slice took the `hash` `patch` needs.
 * A clipped string keeps its head and its tail.
 */
export function buildRuntimeV2ToolResultRecord(
  result: RuntimeResultDto['result'],
  maxCharacters: number,
): string {
  const record: RuntimeV2JsonValue = {
    status: result.status,
    structured: result.structured ?? null,
    modelText: result.modelText ?? null,
    error: result.error ?? null,
    // F030: later turns see which images this step returned, by id.
    ...(result.fileIds === undefined ? {} : { fileIds: result.fileIds }),
  };
  return bounded(fitRecord(record, maxCharacters), maxCharacters);
}

/**
 * The stored tool results as one model turn gets them: newest first, whole while
 * `budgetCharacters` lasts, then clipped. A clipped result keeps its hash, path
 * and status however little is left, so the model still knows what it did.
 */
export function fitRuntimeV2ToolResults(
  messages: ChatMessage[],
  budgetCharacters: number,
): ChatMessage[] {
  let remaining = budgetCharacters;
  const fitted = [...messages]
    .reverse()
    .map((message) => {
      if (!isToolResult(message)) return message;
      const content = fitContent(message.content, Math.max(0, remaining));
      remaining -= content.length;
      return content === message.content ? message : { ...message, content };
    })
    .reverse();
  return fitted.every((message, index) => message === messages.at(index)) ? messages : fitted;
}

function isToolResult(message: ChatMessage): boolean {
  if (message.role !== MessageRole.TOOL) return false;
  const metadata = message.metadata as { runtimeV2?: { kind?: unknown } } | null;
  return metadata?.runtimeV2?.kind === 'tool-result';
}

function fitContent(content: string, maxCharacters: number): string {
  if (content.length <= maxCharacters) return content;
  try {
    return fitRecord(JSON.parse(content) as RuntimeV2JsonValue, maxCharacters);
  } catch {
    // A record stored by an older release can end mid-document.
    return clipString(content, Math.max(maxCharacters, RUNTIME_V2_TRANSCRIPT_IDENTITY_CHARACTERS));
  }
}

/**
 * The record with as much of its payload as fits: the longest string budget
 * first, and only when the floor is still too big, fewer array elements.
 */
function fitRecord(record: RuntimeV2JsonValue, maxCharacters: number): string {
  const whole = JSON.stringify(record);
  if (whole.length <= maxCharacters) return whole;
  const floor = RUNTIME_V2_TRANSCRIPT_IDENTITY_CHARACTERS;
  const byStrings = largestFit(floor, maxCharacters, maxCharacters, (strings) =>
    JSON.stringify(clip(record, { strings, elements: Number.MAX_SAFE_INTEGER })),
  );
  if (byStrings !== null) return byStrings;
  const serialize = (elements: number): string =>
    JSON.stringify(clip(record, { strings: floor, elements }));
  return largestFit(0, maxCharacters, maxCharacters, serialize) ?? serialize(0);
}

/** The document of the largest value in range that fits, or null when none does. */
function largestFit(
  low: number,
  high: number,
  maxCharacters: number,
  serialize: (value: number) => string,
): string | null {
  let best: string | null = null;
  let from = low;
  let to = high;
  while (from <= to) {
    const middle = Math.floor((from + to) / 2);
    const document = serialize(middle);
    if (document.length <= maxCharacters) {
      best = document;
      from = middle + 1;
    } else {
      to = middle - 1;
    }
  }
  return best;
}

// `Array.isArray` is declared as `arg is any[]`, which does not remove a
// `readonly` array from the union in the negative branch, so the object case
// below stays polluted without an explicit guard.
function isJsonArray(value: RuntimeV2JsonValue): value is readonly RuntimeV2JsonValue[] {
  return Array.isArray(value);
}

function clip(value: RuntimeV2JsonValue, step?: RuntimeV2TranscriptClipStep): RuntimeV2JsonValue {
  if (step === undefined) return value;
  if (typeof value === 'string') return clipString(value, step.strings);
  if (value === null || typeof value !== 'object') return value;
  return isJsonArray(value) ? clipArray(value, step) : clipObject(value, step);
}

function clipObject(
  value: Readonly<Record<string, RuntimeV2JsonValue>>,
  step: RuntimeV2TranscriptClipStep,
): RuntimeV2JsonValue {
  const entries = Object.entries(value).map(
    ([key, entry]): readonly [string, RuntimeV2JsonValue] => [key, clip(entry, step)],
  );
  return Object.fromEntries(entries) as RuntimeV2JsonValue;
}

/**
 * Keeps the head and the tail. A string at or under the budget is untouched, so
 * a `sha256:` digest survives even at the identity floor.
 */
function clipString(value: string, budget: number): string {
  if (value.length <= budget + RUNTIME_V2_TRANSCRIPT_TRUNCATION_NOTICE.length) return value;
  const head = Math.ceil(budget / 2);
  return `${value.slice(0, head)}${RUNTIME_V2_TRANSCRIPT_TRUNCATION_NOTICE}${value.slice(value.length - (budget - head))}`;
}

function clipArray(
  value: readonly RuntimeV2JsonValue[],
  step: RuntimeV2TranscriptClipStep,
): readonly RuntimeV2JsonValue[] {
  if (value.length <= step.elements) return value.map((entry) => clip(entry, step));
  const kept = value.slice(0, step.elements).map((entry) => clip(entry, step));
  const omitted = value.length - step.elements;
  return [...kept, `…[${String(omitted)} more omitted in transcript]`];
}

// Last resort: hundreds of distinct short keys cannot be clipped leaf by leaf,
// and the stored bound has to hold regardless of shape.
function bounded(document: string, maxCharacters: number): string {
  if (document.length <= maxCharacters) return document;
  const room = maxCharacters - RUNTIME_V2_TRANSCRIPT_TRUNCATION_NOTICE.length;
  return `${document.slice(0, room)}${RUNTIME_V2_TRANSCRIPT_TRUNCATION_NOTICE}`;
}
