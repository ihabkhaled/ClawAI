import { type ImageMaskRefusalCode } from '../../../common/enums';
import {
  MEDIA_CONTENT_REFUSAL_AFTER_RESULT_KEY,
  MEDIA_CONTENT_REFUSAL_CODES,
  MEDIA_CONTENT_REFUSAL_METADATA_KEY,
  MEDIA_GENERATIONS_METADATA_KEY,
} from '../constants/media-tools.constants';
import { MediaGenerationState } from '../enums/media-generation-state.enum';
import { MediaKind } from '../enums/media-kind.enum';
import type { LlmResponse } from '../types/execution.types';
import type { MediaGenerationRef } from '../types/media-tools.types';
import { answerSegmentsField } from './answer-segment.utility';
import { buildPluginMetaPart } from './plugin-metadata.utility';
import { taintMetaPart } from './plugin-taint.utility';
import type { AssembledContext } from '../types/context.types';

/**
 * What a tool loop leaves on a stored answer besides its text: `mediaGenerations`, the cards under
 * it, and `answerSegments`, the bubbles above it. Empty when there is neither, so ordinary messages
 * gain no key. Spread by every store site that can carry them (normal chat, Compare lanes, labs).
 */
export function buildMediaMetaPart(source: {
  mediaGenerations?: readonly MediaGenerationRef[] | undefined;
  answerSegments?: readonly string[] | undefined;
}): Record<string, unknown> {
  const generations = source.mediaGenerations;
  return {
    ...(generations === undefined || generations.length === 0
      ? {}
      : { [MEDIA_GENERATIONS_METADATA_KEY]: generations }),
    ...answerSegmentsField(source.answerSegments),
  };
}

/**
 * What a lab stores besides its text (N1): the media and bubbles of its final step, what the run's tools did
 * (`pluginCalls`) and the marker the NEXT turn reads (`outsideTextUsed`), so a later turn starts tainted. Every lab
 * spreads this, never `buildMediaMetaPart` alone.
 */
export function labToolMetaPart(
  final: {
    mediaGenerations?: readonly MediaGenerationRef[] | undefined;
    answerSegments?: readonly string[] | undefined;
    contentRefusal?: ImageMaskRefusalCode | undefined;
    contentRefusalAfterResult?: boolean | undefined;
  },
  context: AssembledContext | undefined,
): Record<string, unknown> {
  return {
    ...buildMediaMetaPart(final),
    ...(final.contentRefusal === undefined
      ? {}
      : { [MEDIA_CONTENT_REFUSAL_METADATA_KEY]: final.contentRefusal }),
    ...(final.contentRefusalAfterResult === true
      ? { [MEDIA_CONTENT_REFUSAL_AFTER_RESULT_KEY]: true }
      : {}),
    ...taintMetaPart(context),
  };
}

/** The image generations of a response, for the owner link (image-service fills the message id). */
export function imageGenerationIds(
  generations: readonly MediaGenerationRef[] | undefined,
): string[] {
  return (generations ?? []).filter((ref) => ref.kind === 'image').map((ref) => ref.id);
}

/** Carries a response's media and interim bubbles onto a lane result or a judged answer. */
export function mediaGenerationsField(source: {
  mediaGenerations?: readonly MediaGenerationRef[] | undefined;
  answerSegments?: readonly string[] | undefined;
}): { mediaGenerations?: readonly MediaGenerationRef[]; answerSegments?: readonly string[] } {
  return {
    ...(source.mediaGenerations === undefined ? {} : { mediaGenerations: source.mediaGenerations }),
    ...answerSegmentsField(source.answerSegments),
  };
}

/** What the tool loops add to an assistant message: plugins used, media made, interim bubbles. */
export function buildToolMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return { ...buildPluginMetaPart(llmResponse), ...buildMediaMetaPart(llmResponse) };
}

/** The ids of one kind of generation a response made, for the owner link. */
export function mediaGenerationIds(
  generations: readonly MediaGenerationRef[] | undefined,
  kind: MediaKind,
): string[] {
  return (generations ?? []).filter((ref) => ref.kind === kind).map((ref) => ref.id);
}

/** Whether Stop has aborted the run (read through a function so narrowing does not freeze it). */
export function isAbortedSignal(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/**
 * The media a stored assistant message carries (`metadata.mediaGenerations`), read defensively.
 * Repair and Verify rewrite text; the rewritten message keeps these cards, never drops or invents.
 */
export function readStoredMediaGenerations(metadata: unknown): MediaGenerationRef[] {
  if (typeof metadata !== 'object' || metadata === null) return [];
  const raw: unknown = Reflect.get(metadata, MEDIA_GENERATIONS_METADATA_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): MediaGenerationRef[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const kind: unknown = Reflect.get(entry, 'kind');
    const id: unknown = Reflect.get(entry, 'id');
    const status: unknown = Reflect.get(entry, 'status');
    const prompt: unknown = Reflect.get(entry, 'prompt');
    const known = Object.values(MediaKind).find((candidate) => candidate === kind);
    const state = Object.values(MediaGenerationState).find((candidate) => candidate === status);
    return known === undefined || state === undefined || typeof id !== 'string' || id.length === 0
      ? []
      : [{ kind: known, id, status: state, prompt: typeof prompt === 'string' ? prompt : '' }];
  });
}

/** The content refusal a stored lab answer carries, so a repair keeps its notice. */
export function readStoredContentRefusal(metadata: unknown): {
  contentRefusal?: ImageMaskRefusalCode;
  contentRefusalAfterResult?: boolean;
} {
  if (typeof metadata !== 'object' || metadata === null) return {};
  const stored: unknown = Reflect.get(metadata, MEDIA_CONTENT_REFUSAL_METADATA_KEY);
  const code = [...MEDIA_CONTENT_REFUSAL_CODES].find((candidate) => candidate === stored);
  if (code === undefined) return {};
  return Reflect.get(metadata, MEDIA_CONTENT_REFUSAL_AFTER_RESULT_KEY) === true
    ? { contentRefusal: code, contentRefusalAfterResult: true }
    : { contentRefusal: code };
}

/** A video and a video project are one thing the user asked for. */
export function mediaFamily(kind: MediaKind): MediaKind {
  return kind === MediaKind.VIDEO_PROJECT ? MediaKind.VIDEO : kind;
}
