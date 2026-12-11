import {
  VIDEO_OBSERVATION_STORED_MAX_CHARS,
  VIDEO_OBSERVATIONS_STORED_MAX_FRAMES,
} from '../constants/attachment-awareness.constants';
import type { VideoFrameSet } from '../types/video-delivery.types';
import type { StoredVideoFrame, StoredVideoObservations } from '../types/video-memory.types';
import { cutToWholeCharacters } from './whole-character-cut.utility';

/** What to save on an answer: the helper's frame descriptions, bounded. Native frames have no text. */
export function storableVideoObservations(
  sets: readonly VideoFrameSet[] | undefined,
): StoredVideoObservations[] {
  let left = VIDEO_OBSERVATIONS_STORED_MAX_FRAMES;
  return (sets ?? []).flatMap((set): StoredVideoObservations[] => {
    const frames = set.observations.slice(0, left).map((observation) => ({
      timestampMs: observation.timestampMs,
      text: cutToWholeCharacters(observation.text, VIDEO_OBSERVATION_STORED_MAX_CHARS),
    }));
    left -= frames.length;
    return frames.length === 0 ? [] : [{ fileId: set.fileId, frames }];
  });
}

/** `videoObservations` response field, omitted when no frame was described. */
export function videoObservationsPart(sets: readonly VideoFrameSet[] | undefined): {
  videoObservations?: StoredVideoObservations[];
} {
  const observations = storableVideoObservations(sets);
  return observations.length > 0 ? { videoObservations: observations } : {};
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readFrame(value: unknown): StoredVideoFrame[] {
  const frame = asRecord(value);
  const timestampMs = frame?.['timestampMs'];
  const text = frame?.['text'];
  return typeof timestampMs === 'number' && typeof text === 'string' && text.length > 0
    ? [{ timestampMs, text: cutToWholeCharacters(text, VIDEO_OBSERVATION_STORED_MAX_CHARS) }]
    : [];
}

/**
 * The saved frame descriptions of the thread's earlier answers, by video id; the newest answer wins.
 * Metadata is read defensively: a row with another shape contributes nothing.
 */
export function rememberedVideoObservations(
  messages: readonly { role: string; metadata?: unknown }[],
): Map<string, StoredVideoFrame[]> {
  const remembered = new Map<string, StoredVideoFrame[]>();
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages.at(index);
    const saved = asRecord(message?.metadata)?.['videoObservations'];
    if (message?.role !== 'ASSISTANT' || !Array.isArray(saved)) {
      continue;
    }
    for (const entry of saved) {
      const record = asRecord(entry);
      const fileId = record?.['fileId'];
      const frames = record?.['frames'];
      if (typeof fileId === 'string' && Array.isArray(frames) && !remembered.has(fileId)) {
        const read = frames.slice(0, VIDEO_OBSERVATIONS_STORED_MAX_FRAMES).flatMap(readFrame);
        if (read.length > 0) {
          remembered.set(fileId, read);
        }
      }
    }
  }
  return remembered;
}
