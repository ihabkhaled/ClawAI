import { createHash } from 'node:crypto';

import {
  LONG_INPUT_BOUNDARY_SEARCH_SHARE,
  LONG_INPUT_EACH_PART_SAMPLED_NOTE,
  LONG_INPUT_EACH_PART_SYSTEM_PROMPT,
  LONG_INPUT_MAX_PARTS,
  LONG_INPUT_MERGE_SYSTEM_PROMPT,
  LONG_INPUT_MIN_LANE_PARTS,
  LONG_INPUT_MODE_JUDGE_PROMPT,
  LONG_INPUT_NOTES_HEADER,
  LONG_INPUT_PART_BOUNDARIES,
  LONG_INPUT_PARTIAL_NOTES_HEADER,
  LONG_INPUT_READER_SYSTEM_PROMPT,
  LONG_INPUT_RUN_MAX_PARTS,
  LONG_INPUT_SAMPLED_NOTE,
  LONG_OUTPUT_CONTINUE_WORKFLOW,
} from '../constants/long-input.constants';
import type { ChatMessage } from '../../../generated/prisma';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { LongInputPlan } from '../types/long-input.types';
import type { PaygCallOptions } from '../types/payg.types';
import { disabledCrossThreadResult } from './assembled-context.utility';
import { fenceUntrusted, sanitizeUntrustedText } from './untrusted-fence.utility';

/** Where a part may end: the last natural boundary in its final stretch, else the hard limit. */
function cutPoint(text: string, start: number, size: number): number {
  const end = Math.min(text.length, start + size);
  if (end === text.length) {
    return end;
  }
  const floor = end - Math.floor(size * LONG_INPUT_BOUNDARY_SEARCH_SHARE);
  for (const boundary of LONG_INPUT_PART_BOUNDARIES) {
    const at = text.lastIndexOf(boundary, end - boundary.length);
    if (at >= floor && at > start) {
      return at + boundary.length;
    }
  }
  return end;
}

/** The text cut into consecutive parts of at most `partChars`, each ending on a natural boundary when one is near. */
export function splitIntoParts(text: string, partChars: number): string[] {
  const size = Math.max(1, Math.floor(partChars));
  const parts: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = cutPoint(text, start, size);
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}

/** Every part when they are few enough; else `max` parts spread evenly, always the first and the last. */
export function planParts(
  parts: readonly string[],
  requestedMax: number = LONG_INPUT_MAX_PARTS,
): LongInputPlan {
  // A sample needs a first and a last part, so fewer than two is never asked for.
  const max = Math.max(2, requestedMax);
  if (parts.length <= max) {
    return { total: parts.length, picked: parts.map((text, index) => ({ index, text })) };
  }
  const step = (parts.length - 1) / (max - 1);
  const indexes = new Set<number>();
  for (let k = 0; k < max; k += 1) {
    indexes.add(Math.round(k * step));
  }
  return {
    total: parts.length,
    picked: [...indexes]
      .sort((a, b) => a - b)
      .map((index) => ({ index, text: parts.at(index) ?? '' })),
  };
}

function fenced(tag: string, attributes: Array<[string, string]>, text: string): string {
  return fenceUntrusted({
    tag,
    attributes,
    body: sanitizeUntrustedText(text).replaceAll(`</${tag}`, `< /${tag}`),
  });
}

/** The prompt for one part: what the user asked, then the part as fenced data. */
export function buildPartPrompt(
  request: string,
  filename: string,
  part: number,
  total: number,
  text: string,
): string {
  return [
    LONG_INPUT_READER_SYSTEM_PROMPT,
    fenced('user_request', [], request),
    fenced(
      'document_part',
      [
        ['name', filename.replaceAll('"', "'")],
        ['part', `${String(part)} of ${String(total)}`],
      ],
      text,
    ),
  ].join('\n\n');
}

/** The prompt that carries the request out on one part (each-part mode). */
export function buildEachPartPrompt(
  request: string,
  filename: string,
  part: number,
  total: number,
  text: string,
): string {
  return [
    LONG_INPUT_EACH_PART_SYSTEM_PROMPT,
    fenced('user_request', [], request),
    fenced(
      'document_part',
      [
        ['name', filename.replaceAll('"', "'")],
        ['part', `${String(part)} of ${String(total)}`],
      ],
      text,
    ),
  ].join('\n\n');
}

/** The judge prompt: notes or each part. */
export function buildModeJudgePrompt(request: string): string {
  return [LONG_INPUT_MODE_JUDGE_PROMPT, fenced('user_request', [], request)].join('\n\n');
}

/** `{"eachPart": true|false}`; null when unreadable, so the next judge is asked. */
export function parseEachPartVerdict(raw: string): boolean | null {
  const match = /"eachPart"\s*:\s*(true|false)/u.exec(raw);
  return match === null ? null : match[1] === 'true';
}

/** The prompt that merges notes that do not fit yet. */
export function buildMergePrompt(request: string, filename: string, notes: string): string {
  return [
    LONG_INPUT_MERGE_SYSTEM_PROMPT,
    fenced('user_request', [], request),
    fenced('reading_notes', [['name', filename.replaceAll('"', "'")]], notes),
  ].join('\n\n');
}

/** What replaces the oversized file's text in the answering prompt. */
export function formatReadingNotes(
  filename: string,
  plan: LongInputPlan,
  notes: readonly string[],
  merged = false,
  read: number = plan.picked.length,
): string {
  // With a part missing, the header must not tell the model it has the whole file.
  const header = (
    read < plan.picked.length
      ? LONG_INPUT_PARTIAL_NOTES_HEADER.replace('{READ}', String(read))
      : LONG_INPUT_NOTES_HEADER
  )
    .replace('{NAME}', filename)
    .replace('{PARTS}', String(plan.total));
  const sampled =
    plan.picked.length < plan.total
      ? `\n${LONG_INPUT_SAMPLED_NOTE.replace('{READ}', String(plan.picked.length)).replace('{PARTS}', String(plan.total))}`
      : '';
  const body = merged
    ? (notes[0] ?? '').trim()
    : notes
        .map(
          (note, k) =>
            `--- Part ${String((plan.picked.at(k)?.index ?? k) + 1)} of ${String(plan.total)} ---\n${note.trim()}`,
        )
        .join('\n\n');
  return `${header}${sampled}\n\n${body}`;
}

/**
 * Most parts one lane may read when `lanes` models read at once in the same run: an equal share of the run's total,
 * never more than one lane alone may read and never fewer than a sample needs.
 */
export function partsPerLane(lanes: number): number {
  const share = Math.floor(LONG_INPUT_RUN_MAX_PARTS / Math.max(1, lanes));
  return Math.max(LONG_INPUT_MIN_LANE_PARTS, Math.min(LONG_INPUT_MAX_PARTS, share));
}

/** A short stable digest of a request, for keys that must not hold the user's words. */
export function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 24);
}

/** The line that tells a part-by-part answer was not carried out on every part. Empty when every part was. */
export function eachPartSampledNote(read: number, total: number): string {
  return read < total
    ? LONG_INPUT_EACH_PART_SAMPLED_NOTE.replace('{READ}', String(read)).replace(
        '{PARTS}',
        String(total),
      )
    : '';
}

/** The answer of a reading or a continuation the user stopped: what was written stays, nothing more is asked. */
export function cancelledResponse(
  provider: string,
  model: string,
  startedAt: number,
  content = '',
): LlmResponse {
  return {
    content,
    provider,
    model,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: Date.now() - startedAt,
    usedFallback: false,
    finishReason: 'cancelled',
  };
}

/**
 * How a continuation call names itself to the meter: the surface and workflow of the call it continues, a fresh
 * request id of its own (each round is a separate paid call), and never the hold already settled by the first call.
 */
export function continuationPaygCall(
  call: PaygCallOptions | undefined,
  threadId: string,
): PaygCallOptions {
  return {
    ...(call?.surface === undefined ? {} : { surface: call.surface }),
    workflow: call?.workflow ?? LONG_OUTPUT_CONTINUE_WORKFLOW,
    ...(threadId.length === 0 ? {} : { threadId }),
  };
}

/** True when the user stopped the reading before anything was written: the surface makes no answer call. */
export function isStoppedReading(answer: LlmResponse | null): boolean {
  return answer !== null && answer.finishReason === 'cancelled' && answer.content.length === 0;
}

/**
 * The context of one part call: the instruction turns and nothing else the answer call carries (ADR-231 amendment,
 * 2026-11-28). Anything more changes what the part is asked: an attachment count with no files made the model say the
 * file "could not be opened" (measured live), @mentioned plugin and media tools would run once per part, and other
 * chats, research warnings, a save note or the lane's attachment plan would be read into every part.
 */
export function readingContext(
  base: AssembledContext,
  turns: readonly ChatMessage[],
): AssembledContext {
  return {
    ...base,
    systemPrompt: null,
    systemPromptTail: null,
    threadMessages: [...turns],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchWarnings: [],
    researchToolsUsed: [],
    researchRequested: false,
    researchGroundingInjected: false,
    oversizedFiles: [],
    requestedAttachmentCount: undefined,
    earlierFileIds: undefined,
    attachmentDelivery: undefined,
    saveTurnNote: undefined,
    crossThread: disabledCrossThreadResult(),
    pluginRefs: undefined,
    pluginTurn: undefined,
    toolTurns: undefined,
    mediaFinalStep: false,
    mediaToolsHandled: true,
  };
}
