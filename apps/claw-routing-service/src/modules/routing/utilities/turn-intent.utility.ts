import { createHash } from 'node:crypto';
import {
  FILE_FORMAT_SAME,
  FileAction,
  type FileIntent,
  FileMissing,
  FileOpType,
  type TurnIntentPayload,
  type TurnIntentSource,
} from '@claw/shared-types';
import { hasAttachedImageMime } from '@claw/shared-utilities';
import { FILE_GENERATION_PROVIDER } from '../constants/routing.constants';
import {
  mediaFieldSchemas,
  PREVIOUS_TURN_KINDS,
  TURN_INTENT_HEAD_CHARS,
  TURN_INTENT_INSTRUCTION,
  TURN_INTENT_MAX_ATTACHMENT_TYPES,
  TURN_INTENT_MAX_RAW_LENGTH,
  TURN_INTENT_MEDIA_INSTRUCTION,
  TURN_INTENT_MESSAGE_CLOSE,
  TURN_INTENT_MESSAGE_OPEN,
  TURN_INTENT_OMITTED_PREFIX,
  TURN_INTENT_OMITTED_SUFFIX,
  TURN_INTENT_PREFERRED_MODEL_IDS,
  TURN_INTENT_REJECTION_OVERSIZED,
  TURN_INTENT_REPAIR_INSTRUCTION,
  TURN_INTENT_TAIL_CHARS,
  turnIntentAnswerSchema,
} from '../constants/turn-intent.constants';
import {
  DECISION_REJECTION_NO_JSON,
  DECISION_REJECTION_SCHEMA,
  DECISION_REJECTION_UNPARSABLE,
  REPAIR_HINT_RAW_LIMIT,
} from '../constants/router-decision-schema.constants';
import type {
  AnswerValidationResult,
  RouterAnswerValidator,
  RouterChainEntryInput,
} from '../types/router-inference.types';
import type { RoutingDecisionResult } from '../types/routing.types';
import type {
  MediaAwareTurnIntentPayload,
  MediaIntent,
  PreviousTurnKind,
  TurnIntentAnswer,
  TurnIntentRequest,
} from '../types/turn-intent.types';
import {
  actionNamed,
  FILE_NEEDS_SOURCE_ACTIONS,
  fileIntentAnswerSchema,
  STATED_FORMULA,
  TURN_INTENT_FILE_INSTRUCTION,
} from '../constants/file-intent-answer.constants';
import type {
  FileAwareTurnIntentPayload,
  FileManifest,
  FileUnderstandingLimits,
} from '../types/file-understanding.types';
import { FILE_UNKNOWN_LANGUAGE } from '../constants/file-text.constants';
import { fallbackFileIntent } from './file-fallback.utility';
import { languageOfWords } from './file-language.utility';
import {
  gateFileIntent,
  isWorkOnFile,
  kindForFileIntent,
  settleWithWords,
  withSearchKind,
} from './file-intent-gate.utility';
import {
  withoutGuessedColumns,
  withoutGuessedWatermark,
  withoutNulls,
} from './file-answer.utility';
import { renderFileManifest } from './file-manifest.utility';
import { sourcesMeant } from './file-source.utility';
import { asksForADocument, pointsToAFile } from './file-pointer.utility';
import { extractJsonObject } from './router-decision-validation.utility';

/**
 * Head + tail of a long message with a marker in between. The request is
 * nearly always at one end of a pasted document, and the excerpt keeps the
 * classifier inside the router's input budget.
 */
export function excerptTurnMessage(
  message: string,
  headChars: number = TURN_INTENT_HEAD_CHARS,
  tailChars: number = TURN_INTENT_TAIL_CHARS,
): string {
  if (message.length <= headChars + tailChars) return message;
  const omitted = message.length - headChars - tailChars;
  return [
    message.slice(0, headChars),
    `${TURN_INTENT_OMITTED_PREFIX}${String(omitted)}${TURN_INTENT_OMITTED_SUFFIX}`,
    message.slice(message.length - tailChars),
  ].join('\n');
}

/** The full classifier prompt: instruction, turn facts, then the delimited message. */
export function buildTurnIntentPrompt(request: TurnIntentRequest, maxFiles = 0): string {
  const attachments = (request.attachmentMimeTypes ?? []).slice(
    0,
    TURN_INTENT_MAX_ATTACHMENT_TYPES,
  );
  const manifest = request.fileManifest;
  return [
    TURN_INTENT_INSTRUCTION,
    ...(manifest === undefined
      ? []
      : [TURN_INTENT_FILE_INSTRUCTION, renderFileManifest(manifest, maxFiles)]),
    TURN_INTENT_MEDIA_INSTRUCTION,
    '',
    `PREVIOUS_ASSISTANT_TURN_KIND: ${request.previousTurnKind ?? 'UNKNOWN'}`,
    `ATTACHMENTS: ${attachments.length === 0 ? 'none' : attachments.join(', ')}`,
    `PICKED_MODEL_KIND: ${request.pickedModelKind ?? 'AUTO'}`,
    TURN_INTENT_MESSAGE_OPEN,
    excerptTurnMessage(request.message),
    TURN_INTENT_MESSAGE_CLOSE,
  ].join('\n');
}

/** Parses one raw classifier answer against the strict schema. */
export function validateTurnIntentAnswer(raw: string): AnswerValidationResult<TurnIntentAnswer> {
  if (raw.length > TURN_INTENT_MAX_RAW_LENGTH) {
    return { valid: false, rejection: TURN_INTENT_REJECTION_OVERSIZED };
  }
  const candidate = extractJsonObject(raw);
  if (candidate === null) return { valid: false, rejection: DECISION_REJECTION_NO_JSON };
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return { valid: false, rejection: DECISION_REJECTION_UNPARSABLE };
  }
  const result = turnIntentAnswerSchema.safeParse(parsed);
  return result.success
    ? { valid: true, decision: result.data }
    : { valid: false, rejection: DECISION_REJECTION_SCHEMA };
}

/** The coordinator validator for the turn-intent answer shape. */
export function turnIntentValidator(): RouterAnswerValidator<TurnIntentAnswer> {
  return {
    validate: validateTurnIntentAnswer,
    confidenceOf: (answer) => answer.confidence,
    repairHint: (raw) =>
      `${TURN_INTENT_REPAIR_INSTRUCTION}\n\nYour previous answer:\n${raw.slice(0, REPAIR_HINT_RAW_LIMIT)}`,
  };
}

/**
 * Cache key for one turn. The message is hashed so the cache never holds user
 * text; every fact the prompt carries is part of the key, so a changed
 * attachment or pick is a different question.
 */
export function turnIntentCacheKey(request: TurnIntentRequest): string {
  const digest = createHash('sha256').update(request.message).digest('hex');
  return [
    request.userId ?? '-',
    request.threadId ?? '-',
    request.previousTurnKind ?? '-',
    request.pickedModelKind ?? '-',
    (request.attachmentMimeTypes ?? []).join(','),
    request.fileManifest === undefined ? '-' : JSON.stringify(request.fileManifest),
    digest,
  ].join('|');
}

/** `previousTurnKind` off an untrusted payload: a known value or undefined. */
export function parsePreviousTurnKind(value: unknown): PreviousTurnKind | undefined {
  return PREVIOUS_TURN_KINDS.find((kind) => kind === value);
}

/** Whether an answer that is not FILE still says that something is to be done with one. */
function namesFileWork(file: unknown): boolean {
  const action: unknown =
    typeof file === 'object' && file !== null ? Reflect.get(file, 'action') : '';
  return (
    typeof action === 'string' && action !== '' && actionNamed(action) !== FileAction.ANSWER_ONLY
  );
}

/** "File" with nothing behind it: no file in the chat, and no word of the message about one. */
function isAboutNoFile(
  { message }: TurnIntentRequest,
  manifest: FileManifest,
  limits: FileUnderstandingLimits,
): boolean {
  const isShort = message.length <= limits.fallbackMaxChars;
  return manifest.items.length === 0 && isShort && !pointsToAFile(message);
}

/** A question that names nothing the user said: no type, no change, no words of the model. */
function asksAboutNothing({ action, outputFormats, ops, reply, library }: FileIntent): boolean {
  const isBare = outputFormats.length === 0 && ops.length === 0;
  return action === FileAction.ASK && isBare && reply === undefined && library === undefined;
}

/** "Make it shorter" about the last answer, with no file and no type named, is answered in the chat. */
function isAboutTheAnswer(
  { action, sources, outputFormats }: FileIntent,
  message: string,
): boolean {
  return (
    FILE_NEEDS_SOURCE_ACTIONS.has(action) &&
    sources.join() === 'THREAD' &&
    outputFormats.length === 0 &&
    !pointsToAFile(message) &&
    !asksForADocument(message)
  );
}

/**
 * A FILE answer whose file part cannot be used. The model writer would invent a document instead of
 * working on the user's file, so a plain short request is read without the model. Anything else
 * becomes a question, or a chat answer when a question is already open or no file is meant.
 */
function rejectedFileIntent(
  answer: TurnIntentAnswer,
  request: TurnIntentRequest,
  manifest: FileManifest,
  limits: FileUnderstandingLimits,
): FileIntent {
  const { message, previousTurnKind } = request;
  const plain = fallbackFileIntent({ message, manifest, previousTurnKind }, limits);
  if (plain !== null) return plain;
  const [first, ...others] = manifest.items;
  const several = others.length > 0;
  const asked = manifest.pendingQuestion !== undefined || isAboutNoFile(request, manifest, limits);
  return {
    action: asked ? FileAction.ANSWER_ONLY : FileAction.ASK,
    sources: first === undefined || several ? [] : [first.handle],
    outputFormats: [],
    ops: [],
    ambiguity: asked
      ? null
      : {
          missing: several ? FileMissing.SOURCE : FileMissing.VALUE,
          choices: several ? manifest.items.slice(0, 4).map((item) => item.name) : [],
        },
    refusal: null,
    language: 'und',
    confidence: answer.confidence,
  };
}

/** A message that writes out a formula is never answered with "what exactly should I change?". */
function withStatedFormula(intent: FileIntent | null, message: string): FileIntent | null {
  const asksForValue =
    intent?.action === FileAction.ASK && intent.ambiguity?.missing === FileMissing.VALUE;
  if (!asksForValue || intent.sources.length !== 1 || !STATED_FORMULA.test(message)) {
    return intent;
  }
  const { reply: _, ...rest } = intent;
  return {
    ...rest,
    action: FileAction.EDIT,
    outputFormats: [FILE_FORMAT_SAME],
    changesWords: true,
    ambiguity: null,
  };
}

/** The file part of an answer after its schema and the gate, or null when the turn has none. */
function readFileIntent(
  answer: TurnIntentAnswer,
  request: TurnIntentRequest,
  manifest: FileManifest,
  limits: FileUnderstandingLimits,
): FileIntent | null {
  const file = withoutNulls(answer.file);
  const parsed = fileIntentAnswerSchema.safeParse(file);
  if (parsed.success && answer.confidence >= limits.askConfidence) {
    const { message, previousTurnKind } = request;
    const sources = sourcesMeant(parsed.data, message, manifest);
    const asked = withoutGuessedColumns({ ...parsed.data, sources }, message);
    const gated = gateFileIntent(
      withoutGuessedWatermark(asked, message, manifest),
      answer.confidence,
      manifest,
      limits,
      previousTurnKind,
    );
    // An answer to an open question means more than its own words.
    if (manifest.pendingQuestion !== undefined) return gated;
    // Read as a follow-up even when it is the first message: that shows whether it holds material.
    const readAfter = gated.sources.join() === 'PASTE' ? 'TEXT' : undefined;
    const words = fallbackFileIntent(
      { message, manifest, previousTurnKind: previousTurnKind ?? readAfter },
      limits,
    );
    const settled = settleWithWords(gated, words);
    return (asksAboutNothing(settled) && isAboutNoFile(request, manifest, limits)) ||
      isAboutTheAnswer(settled, message)
      ? { ...settled, action: FileAction.ANSWER_ONLY, ambiguity: null }
      : withSearchKind(settled, message);
  }
  // No file part and nothing to work on: new content, which the writer makes.
  const isNewContent =
    file === undefined &&
    manifest.items.length === 0 &&
    (answer.fileFormat !== null ||
      request.message.length > limits.fallbackMaxChars ||
      asksForADocument(request.message));
  if (answer.intent === 'FILE') {
    return isNewContent ? null : rejectedFileIntent(answer, request, manifest, limits);
  }
  const { message, previousTurnKind } = request;
  const words = fallbackFileIntent({ message, manifest, previousTurnKind }, limits);
  // "Sound only" with a video is also read as a request to speak.
  const isOtherWork = answer.intent === 'TEXT' || answer.intent === 'AUDIO_SPEECH';
  const isClear = isOtherWork && isWorkOnFile(words);
  return isClear || (!parsed.success && namesFileWork(file)) ? words : null;
}

function primaryLanguage(tag: string): string {
  return tag.toLowerCase().split('-').at(0) ?? '';
}

/**
 * The reply is written in the language of the message, also when the model named none, or named the
 * language the file is to be translated into ("again but in arabic").
 */
function withLanguage(
  intent: FileIntent,
  message: string,
  limits: FileUnderstandingLimits,
): FileIntent {
  if (message.length > limits.fallbackMaxChars) return intent;
  const isTarget = intent.ops.some(
    (op) =>
      op.type === FileOpType.TRANSLATE &&
      primaryLanguage(op.targetLanguage) === primaryLanguage(intent.language),
  );
  if (intent.language !== FILE_UNKNOWN_LANGUAGE && !isTarget) return intent;
  const language = languageOfWords(message);
  return isTarget && language === FILE_UNKNOWN_LANGUAGE ? intent : { ...intent, language };
}

/**
 * Runs the answer's `file` part through its schema and the deterministic gate. Without a manifest, or
 * with the switch off, the answer stands exactly as before.
 */
export function applyFileIntent(
  answer: TurnIntentAnswer,
  request: TurnIntentRequest,
  limits: FileUnderstandingLimits,
): TurnIntentAnswer {
  const { file: _file, ...plain } = answer;
  const manifest = request.fileManifest;
  if (manifest === undefined || !limits.enabled) return plain;
  const read = withStatedFormula(
    readFileIntent(answer, request, manifest, limits),
    request.message,
  );
  if (read === null) return plain;
  const fileIntent = withLanguage(read, request.message, limits);
  const intent = kindForFileIntent(answer.intent, fileIntent, manifest);
  return {
    ...plain,
    intent,
    fileFormat: intent === 'FILE' ? (fileIntent.outputFormats[0] ?? plain.fileFormat) : null,
    fileIntent,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The media part of an answer, field by field: a field that fails its schema is left out and the others
 * stay. Null counts as unsaid. Nothing stated at all is undefined.
 */
export function readMediaIntent(media: unknown): MediaIntent | undefined {
  if (!isRecord(media)) return undefined;
  const said = new Map(Object.entries(media));
  const read = new Map<string, unknown>();
  for (const [key, schema] of Object.entries(mediaFieldSchemas)) {
    const parsed = schema.safeParse(said.get(key));
    if (parsed.success) read.set(key, parsed.data);
  }
  return read.size === 0 ? undefined : (Object.fromEntries(read) as MediaIntent);
}

/** Whether what the media part says it builds on is really there in this turn. */
function isSourceThere(
  source: NonNullable<MediaIntent['source']>,
  request: TurnIntentRequest,
): boolean {
  const mimes = request.attachmentMimeTypes ?? [];
  switch (source) {
    case 'ATTACHED_IMAGE':
      return hasAttachedImageMime(mimes);
    case 'ATTACHED_FILE':
      return (
        (request.fileManifest?.items.length ?? 0) > 0 ||
        mimes.some((mime) => !/^(image|video|audio)\//iu.test(mime.trim()))
      );
    case 'LAST_VIDEO':
      return request.previousTurnKind === 'VIDEO';
    case 'LAST_ANSWER':
      return request.previousTurnKind !== undefined;
  }
}

/** The media part after its schema and the gate. Only a VIDEO turn keeps one; a source that is not there is dropped. */
function gatedMediaIntent(
  answer: TurnIntentAnswer,
  request: TurnIntentRequest,
): MediaIntent | undefined {
  if (answer.intent !== 'VIDEO') return undefined;
  const read = readMediaIntent(answer.media);
  if (read === undefined) return undefined;
  const { source, voiceLanguage, ...rest } = read;
  const kept: MediaIntent = {
    ...rest,
    ...(source !== undefined && isSourceThere(source, request) ? { source } : {}),
    // A language for the voice of a video that has none is a contradiction, not a wish.
    ...(voiceLanguage !== undefined && read.voice !== false ? { voiceLanguage } : {}),
  };
  return Object.keys(kept).length === 0 ? undefined : kept;
}

/**
 * Moves the raw `media` of an answer to `mediaIntent`, gated. Without a VIDEO turn that stated
 * something, the answer carries no media part, exactly as before.
 */
export function applyMediaIntent(
  answer: TurnIntentAnswer,
  request: TurnIntentRequest,
): TurnIntentAnswer {
  const { media: _media, ...plain } = answer;
  const mediaIntent = gatedMediaIntent(answer, request);
  return mediaIntent === undefined ? plain : { ...plain, mediaIntent };
}

/**
 * The published payload for a classifier answer. IMAGE_EDIT without an attached
 * image cannot be an edit, so it is published as the generation it becomes.
 */
export function modelTurnIntentPayload(
  answer: TurnIntentAnswer,
  hasAttachedImage: boolean,
): MediaAwareTurnIntentPayload {
  const kind =
    answer.intent === 'IMAGE_EDIT' && !hasAttachedImage ? 'IMAGE_GENERATE' : answer.intent;
  return {
    kind,
    confidence: answer.confidence,
    source: 'MODEL',
    ...(kind === 'FILE' && answer.fileFormat !== null ? { fileFormat: answer.fileFormat } : {}),
    ...(answer.fileIntent === undefined ? {} : { file: answer.fileIntent }),
    ...(kind === 'VIDEO' && answer.mediaIntent !== undefined ? { media: answer.mediaIntent } : {}),
  };
}

/** The payload for a reading of the words alone. A stored file is found or sent, never generated. */
export function wordsTurnIntentPayload(
  file: FileIntent,
  manifest: FileManifest,
): FileAwareTurnIntentPayload {
  const kind = kindForFileIntent('FILE', file, manifest);
  return {
    kind,
    ...(kind === 'FILE' ? { fileFormat: file.outputFormats[0] } : {}),
    confidence: file.confidence,
    source: 'HEURISTIC',
    file,
  };
}

/**
 * The payload for a decision the keyword detectors made. Undefined when the
 * decision is no generation, so chat-service keeps its legacy behaviour.
 */
export function heuristicTurnIntentPayload(
  decision: RoutingDecisionResult,
): TurnIntentPayload | undefined {
  const source: TurnIntentSource = 'HEURISTIC';
  if (decision.selectedProvider === FILE_GENERATION_PROVIDER) {
    return { kind: 'FILE', confidence: decision.confidence, source };
  }
  if (!decision.selectedProvider.startsWith('IMAGE_')) return undefined;
  const kind = decision.reasonTags.includes('image_edit') ? 'IMAGE_EDIT' : 'IMAGE_GENERATE';
  return { kind, confidence: decision.confidence, source };
}

/**
 * The published chain with the classifier's measured-best models first (relative order
 * otherwise kept). `order` is renumbered because the coordinator walks by it.
 */
export function preferTurnIntentModels(
  chain: readonly RouterChainEntryInput[],
  attemptTimeoutMs = 0,
  preferred: readonly string[] = TURN_INTENT_PREFERRED_MODEL_IDS,
): RouterChainEntryInput[] {
  const rank = (entry: RouterChainEntryInput): number => {
    const index = preferred.indexOf(entry.providerModelId);
    return index === -1 ? preferred.length : index;
  };
  return [...chain]
    .sort((left, right) => rank(left) - rank(right) || left.order - right.order)
    .map((entry, index) => ({
      ...entry,
      order: index + 1,
      // The chain is timed for a one-line routing decision; this answer is longer.
      attemptTimeoutMs: Math.max(entry.attemptTimeoutMs, attemptTimeoutMs),
    }));
}
