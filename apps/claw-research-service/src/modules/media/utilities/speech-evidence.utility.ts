import { DIRECT_FETCH_CONFIDENCE } from '../../../common/constants/url-detection.constants';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { hostLaneKey } from '../../research/utilities/fetch-batch.utility';
import { timeMarker } from '../../research/utilities/transcript.utility';
import {
  SPEECH_PENDING_NOTE,
  SPEECH_REFUSAL_NOTES,
  SPEECH_SEGMENT_MAX_CHARS,
  SPEECH_SNIPPET_HEADING,
  SPEECH_SNIPPET_MAX_CHARS,
  SPEECH_TRANSIENT_REFUSALS,
} from '../constants/media-speech.constants';
import { SpeechRefusal } from '../enums/speech-refusal.enum';
import { TranscribeMediaOutcome } from '../enums/transcribe-media-outcome.enum';
import { mediaFileName } from './user-media.utility';
import type { TranscriptSegment } from '../../research/types/media-frontier.types';
import type {
  MediaTranscriptionAnswer,
  SpeechJobResult,
  SpeechRunResult,
  SpeechSettlement,
} from '../types/media-speech.types';

const REFUSAL_NOTES: ReadonlyMap<string, string> = new Map(Object.entries(SPEECH_REFUSAL_NOTES));

const linkedFrom = (url: string): string =>
  `The audio or video you linked from ${hostLaneKey(url)}`;

export function refusalNote(url: string, reason: SpeechRefusal): string {
  return `${linkedFrom(url)} was not transcribed: ${REFUSAL_NOTES.get(reason) ?? ''}`;
}

/** A run with no recording to read. */
export function nothingSpoken(): SpeechRunResult {
  return { item: null, warnings: [], toolsUsed: [] };
}

/** A job that ended before any provider was asked: nothing used, nothing paid. */
export function unspentSettlement(result: SpeechRefusal): SpeechSettlement {
  return {
    billedSeconds: 0,
    costMicroUsd: 0,
    costKnown: true,
    result,
    provider: null,
    model: null,
  };
}

export function pendingNote(url: string): string {
  return `${linkedFrom(url)}: its transcription ${SPEECH_PENDING_NOTE}`;
}

/** Timed lines up to the source's size, cut at a line. */
function timedLines(segments: readonly TranscriptSegment[]): {
  text: string;
  used: TranscriptSegment[];
} {
  const used: TranscriptSegment[] = [];
  const lines: string[] = [];
  let size = 0;
  for (const segment of segments) {
    const text = segment.text.replaceAll(/\s+/gu, ' ').trim().slice(0, SPEECH_SEGMENT_MAX_CHARS);
    const line = `${timeMarker(segment.startSec)} ${text}`;
    if (size + line.length > SPEECH_SNIPPET_MAX_CHARS) {
      break;
    }
    if (text.length > 0) {
      used.push({ startSec: segment.startSec, text });
      lines.push(line);
      size += line.length + 1;
    }
  }
  return { text: lines.join('\n'), used };
}

const FILE_SERVICE_REFUSALS: ReadonlyMap<string, SpeechRefusal> = new Map([
  ['TOO_LONG', SpeechRefusal.TOO_LONG],
  ['TOO_LARGE', SpeechRefusal.TOO_LARGE],
  ['UNREADABLE', SpeechRefusal.UNREADABLE],
  ['UNSUPPORTED', SpeechRefusal.UNREADABLE],
  ['NO_AUDIO_TRACK', SpeechRefusal.NO_SPEECH],
  ['COST_CAP', SpeechRefusal.UNAVAILABLE],
  ['NO_PROVIDER', SpeechRefusal.UNAVAILABLE],
  ['REJECTED', SpeechRefusal.SAFETY_BLOCKED],
  ['SCANNER_UNAVAILABLE', SpeechRefusal.SCANNER_UNAVAILABLE],
]);

/** True when file-service refused for an outage that a retry may fix: that answer is never cached. */
export function isTransientRefusal(answer: MediaTranscriptionAnswer): boolean {
  const reason = FILE_SERVICE_REFUSALS.get(answer.reason ?? '');
  return (
    answer.outcome === TranscribeMediaOutcome.REFUSED &&
    reason !== undefined &&
    SPEECH_TRANSIENT_REFUSALS.has(reason)
  );
}

/** file-service's answer as one timed source, or the reason there is none. */
export function speechResultOf(url: string, answer: MediaTranscriptionAnswer): SpeechJobResult {
  if (answer.outcome === TranscribeMediaOutcome.NO_SPEECH) {
    return { item: null, note: refusalNote(url, SpeechRefusal.NO_SPEECH) };
  }
  const { text, used } = timedLines(
    answer.outcome === TranscribeMediaOutcome.TRANSCRIBED ? answer.segments : [],
  );
  if (used.length === 0) {
    const reason = FILE_SERVICE_REFUSALS.get(answer.reason ?? '');
    return { item: null, note: refusalNote(url, reason ?? SpeechRefusal.TRANSCRIPTION_FAILED) };
  }
  const cut =
    used.length < answer.segments.length ? ' Only the first part of the transcript fits.' : '';
  return {
    item: {
      id: sha1Short(`speech:${url}`),
      title: `Transcript: ${mediaFileName(url)}`,
      url,
      snippet: `${SPEECH_SNIPPET_HEADING}\n${text}`,
      source: 'fetch',
      providerKind: null,
      publishedAt: null,
      fetchedAt: new Date().toISOString(),
      confidence: DIRECT_FETCH_CONFIDENCE,
      fetchStatus: 'OK',
      media: {
        kind: 'speech',
        language: answer.language,
        host: hostLaneKey(url),
        segments: used,
      },
    },
    note: `${linkedFrom(url)} was transcribed by speech-to-text (${String(Math.ceil(answer.durationSeconds))} seconds). An automatic transcript can contain mistakes.${cut}`,
  };
}
