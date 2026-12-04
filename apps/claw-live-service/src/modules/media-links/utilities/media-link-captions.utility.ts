// Which caption track to ask for, and the reading of its VTT or SRT text. Pure. The parser follows
// research-service's `parseTimedText` (rolling captions repeat a line), with milliseconds and caps.

import { type MediaLinkCaptionCue, MediaLinkCaptionSource } from '@claw/shared-types';

import { cleanHighlightText } from '../../highlights/research/utilities/highlight-untrusted-text.utility';
import {
  MEDIA_LINK_CAPTION_MAX_LINES,
  MEDIA_LINK_CUE_ARROW,
  MEDIA_LINK_CUE_ENTITIES,
  MEDIA_LINK_CUE_LINE_MAX_CHARS,
  MEDIA_LINK_CUE_TAG_PATTERN,
  MEDIA_LINK_CUE_TIME_PATTERN,
  MEDIA_LINK_MAX_CUES,
  MEDIA_LINK_TRANSCRIPT_MAX_CHARS,
} from '../constants/media-link.constants';
import {
  MEDIA_LINK_CAPTION_KEY_PATTERN,
  MEDIA_LINK_MAX_UNKNOWN_AUTO_TRACKS,
  MEDIA_LINK_ORIGINAL_SUFFIX,
} from '../constants/media-link-ytdlp.constants';
import type { MediaLinkCaptionTrack, MediaLinkInfo } from '../types/media-link.types';

/** `en-orig`, `en-US` and `en` are all `en`. */
export function captionLanguageOf(key: string): string {
  return (key.split('-')[0] ?? '').toLowerCase();
}

function keysOf(tracks: Record<string, unknown> | undefined): string[] {
  return Object.keys(tracks ?? {}).filter((key) => MEDIA_LINK_CAPTION_KEY_PATTERN.test(key));
}

function manualTrack(key: string | undefined): MediaLinkCaptionTrack | null {
  return key === undefined ? null : { key, source: MediaLinkCaptionSource.MANUAL };
}

function autoTrack(key: string | undefined): MediaLinkCaptionTrack | null {
  return key === undefined ? null : { key, source: MediaLinkCaptionSource.AUTO };
}

/**
 * A written track in a preferred language, else the video's own speech. A platform's automatic list
 * holds machine translations of every language: only the original one is ever taken from it.
 */
export function pickMediaLinkCaptionTrack(
  info: MediaLinkInfo,
  preferred: readonly string[],
): MediaLinkCaptionTrack | null {
  const manual = keysOf(info.subtitles);
  const auto = keysOf(info.automatic_captions);
  const spoken = info.language === undefined ? null : captionLanguageOf(info.language);
  const original =
    auto.find((key) => key.endsWith(MEDIA_LINK_ORIGINAL_SUFFIX)) ??
    auto.find((key) => key === info.language);
  const originalLanguage = spoken ?? (original === undefined ? null : captionLanguageOf(original));
  const inManual = (language: string | null): string | undefined =>
    manual.find((key) => captionLanguageOf(key) === language);
  return (
    manualTrack(preferred.map(inManual).find((key) => key !== undefined)) ??
    (original !== undefined && preferred.includes(captionLanguageOf(original))
      ? autoTrack(original)
      : null) ??
    manualTrack(inManual(originalLanguage)) ??
    autoTrack(original) ??
    manualTrack(manual[0]) ??
    autoTrack(auto.length <= MEDIA_LINK_MAX_UNKNOWN_AUTO_TRACKS ? auto[0] : undefined)
  );
}

/** The start of a timing line (`00:01:02.500 --> …` or `01:02,500 --> …`) in milliseconds. */
function startMsOf(timingLine: string): number | null {
  const start = timingLine.slice(0, timingLine.indexOf(MEDIA_LINK_CUE_ARROW)).trim();
  const match = MEDIA_LINK_CUE_TIME_PATTERN.exec(start);
  if (match === null) return null;
  const [, hours = '0', minutes = '0', seconds = '0', fraction = '0'] = match;
  const whole = (Number(hours) * 60 + Number(minutes)) * 60 + Number(seconds);
  return whole * 1000 + Number(fraction.padEnd(3, '0'));
}

/** One line of caption text: tags off, entities read, then cleaned like all untrusted text. */
function cueText(line: string): string {
  let text = line
    .slice(0, MEDIA_LINK_CUE_LINE_MAX_CHARS)
    .replaceAll(MEDIA_LINK_CUE_TAG_PATTERN, '');
  for (const [entity, character] of MEDIA_LINK_CUE_ENTITIES) {
    text = text.replaceAll(entity, character);
  }
  return cleanHighlightText(text, MEDIA_LINK_CUE_LINE_MAX_CHARS);
}

export function parseMediaLinkCaptions(body: string): MediaLinkCaptionCue[] {
  const cues: MediaLinkCaptionCue[] = [];
  let open: { startMs: number; lines: string[] } | null = null;
  let previous = '';
  let size = 0;
  const lines = body.split('\n', MEDIA_LINK_CAPTION_MAX_LINES);
  // The extra empty line closes the last cue.
  for (const raw of [...lines, '']) {
    const line = raw.trim();
    const timing = line.includes(MEDIA_LINK_CUE_ARROW);
    if (timing || line === '') {
      const text: string = open?.lines.join(' ') ?? '';
      if (open !== null && text !== '') {
        size += text.length;
        if (size > MEDIA_LINK_TRANSCRIPT_MAX_CHARS) break;
        cues.push({ startMs: open.startMs, text });
        if (cues.length >= MEDIA_LINK_MAX_CUES) break;
      }
      const startMs = timing ? startMsOf(line) : null;
      open = startMs === null ? null : { startMs, lines: [] };
    } else if (open !== null) {
      const text = cueText(line);
      if (text !== '' && text !== previous) {
        open.lines.push(text);
        previous = text;
      }
    }
  }
  return cues;
}
