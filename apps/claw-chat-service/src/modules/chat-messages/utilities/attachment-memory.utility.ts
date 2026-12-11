import {
  IMAGE_OBSERVATION_STORED_MAX_CHARS,
  IMAGE_OBSERVATIONS_STORED_MAX_IMAGES,
  VIDEO_OBSERVATIONS_STORED_MAX_FRAMES,
} from '../constants/attachment-awareness.constants';
import type { AttachmentDeliveryPlan } from '../types/attachment-delivery.types';
import type {
  AttachmentMemoryPart,
  StoredImageObservation,
} from '../types/attachment-memory.types';
import type { AssembledContext } from '../types/context.types';
import type { StoredVideoObservations } from '../types/video-memory.types';
import { videoObservationsPart } from './video-observation-memory.utility';
import { cutToWholeCharacters } from './whole-character-cut.utility';

/**
 * What the helper wrote about one lane's attachments, bounded. An image carried
 * from an earlier turn is not saved again: its description is already on that
 * turn's answer, and this lane may hold a shortened copy of it.
 */
export function laneAttachmentMemory(
  plan: Pick<AttachmentDeliveryPlan, 'derivedImages' | 'videoFrames'>,
  earlierFileIds: readonly string[] = [],
): AttachmentMemoryPart {
  const earlier = new Set(earlierFileIds);
  const images = (plan.derivedImages ?? []).filter((image) => !earlier.has(image.fileId));
  return {
    ...videoObservationsPart(plan.videoFrames),
    ...imagePart(images),
  };
}

/** The memory fields one response carries, as they are (`laneAttachmentMemory` already bounded them). */
export function responseAttachmentMemory(response: AttachmentMemoryPart): AttachmentMemoryPart {
  const { videoObservations, imageObservations } = response;
  return {
    ...(videoObservations === undefined ? {} : { videoObservations }),
    ...(imageObservations === undefined ? {} : { imageObservations }),
  };
}

/**
 * The metadata an answer stores, merged from every call that worked on the turn
 * (lanes, tiers, stages): the fullest copy of each file wins. Empty when no
 * helper described anything.
 */
export function attachmentMemoryMetaPart(
  parts: readonly AttachmentMemoryPart[] | undefined,
): AttachmentMemoryPart {
  const videos = new Map<string, StoredVideoObservations>();
  const images = new Map<string, StoredImageObservation>();
  for (const part of parts ?? []) {
    for (const video of part.videoObservations ?? []) {
      if (video.frames.length > (videos.get(video.fileId)?.frames.length ?? 0)) {
        videos.set(video.fileId, video);
      }
    }
    for (const image of part.imageObservations ?? []) {
      if (image.text.length > (images.get(image.fileId)?.text.length ?? 0)) {
        images.set(image.fileId, image);
      }
    }
  }
  return {
    ...videoPart([...videos.values()]),
    ...imagePart([...images.values()]),
  };
}

/**
 * The saved image descriptions of the thread's earlier answers, for the files
 * this turn still carries; the newest answer wins. Metadata is read
 * defensively: a row with another shape contributes nothing.
 */
export function rememberedImageObservations(
  messages: readonly { role: string; metadata?: unknown }[],
  fileIds: readonly string[],
): StoredImageObservation[] {
  const wanted = new Set(fileIds);
  const remembered = new Map<string, StoredImageObservation>();
  for (let index = messages.length - 1; index >= 0 && wanted.size > 0; index -= 1) {
    const message = messages.at(index);
    const saved = asRecord(message?.metadata)?.['imageObservations'];
    if (message?.role !== 'ASSISTANT' || !Array.isArray(saved)) {
      continue;
    }
    for (const image of saved.flatMap(readImage)) {
      if (wanted.delete(image.fileId)) {
        remembered.set(image.fileId, image);
      }
    }
  }
  return [...remembered.values()];
}

/**
 * The turn's attachment memory on a fresh context: the descriptions saved
 * earlier for the files it carries, and an empty log every call of this turn
 * writes into (lanes spread the context, so they share the one array).
 */
export function attachmentMemoryContextFields(
  threadMessages: readonly { role: string; metadata?: unknown }[],
  fileCount: number,
  earlierFileIds: readonly string[],
): Pick<AssembledContext, 'attachmentMemory' | 'rememberedImages'> {
  if (fileCount === 0) {
    return {};
  }
  const rememberedImages = rememberedImageObservations(threadMessages, earlierFileIds);
  return {
    attachmentMemory: [],
    ...(rememberedImages.length > 0 ? { rememberedImages } : {}),
  };
}

function videoPart(videos: readonly StoredVideoObservations[]): AttachmentMemoryPart {
  let left = VIDEO_OBSERVATIONS_STORED_MAX_FRAMES;
  const bounded = videos.flatMap((video): StoredVideoObservations[] => {
    const frames = video.frames.slice(0, left);
    left -= frames.length;
    return frames.length === 0 ? [] : [{ fileId: video.fileId, frames }];
  });
  return bounded.length > 0 ? { videoObservations: bounded } : {};
}

function imagePart(images: readonly StoredImageObservation[]): AttachmentMemoryPart {
  const bounded = images
    .filter((image) => image.text.trim().length > 0)
    .slice(0, IMAGE_OBSERVATIONS_STORED_MAX_IMAGES)
    .map((image) => ({
      fileId: image.fileId,
      filename: image.filename,
      helperProvider: image.helperProvider,
      helperModel: image.helperModel,
      text: cutToWholeCharacters(image.text, IMAGE_OBSERVATION_STORED_MAX_CHARS),
    }));
  return bounded.length > 0 ? { imageObservations: bounded } : {};
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readImage(value: unknown): StoredImageObservation[] {
  const image = asRecord(value);
  const fileId = image?.['fileId'];
  const filename = image?.['filename'];
  const helperProvider = image?.['helperProvider'];
  const helperModel = image?.['helperModel'];
  const text = image?.['text'];
  return typeof fileId === 'string' &&
    typeof filename === 'string' &&
    typeof helperProvider === 'string' &&
    typeof helperModel === 'string' &&
    typeof text === 'string' &&
    text.length > 0
    ? [
        {
          fileId,
          filename,
          helperProvider,
          helperModel,
          text: cutToWholeCharacters(text, IMAGE_OBSERVATION_STORED_MAX_CHARS),
        },
      ]
    : [];
}
