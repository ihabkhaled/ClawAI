// Turns yt-dlp's error text into a code. The text echoes the link and the video id: it is read
// here and never logged.

import { HighlightErrorCode } from '@claw/shared-types';

import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import { YTDLP_YOUTUBE_BLOCKED_PATTERN } from '../../../sources/constants/server-pull.constants';
import { PROCESS_STDERR_LINE_MAX_CHARS } from '../../../../common/utilities/process.constants';
import {
  HIGHLIGHT_TRANSIENT_MEDIA_ERRORS,
  HIGHLIGHT_YTDLP_ERROR_RULES,
} from '../constants/highlight-source.constants';
import {
  HIGHLIGHT_YTDLP_ERROR_LINE_PREFIX,
  HIGHLIGHT_YTDLP_ERROR_LINES,
  HIGHLIGHT_YTDLP_FILTERED_MARK,
  HIGHLIGHT_YTDLP_TOO_LARGE_MARK,
} from '../constants/highlight-ytdlp.constants';

/** Keeps the lines worth classifying, at most HIGHLIGHT_YTDLP_ERROR_LINES, newest last. */
export function keepHighlightErrorLine(lines: readonly string[], line: string): string[] {
  const wanted =
    line.startsWith(HIGHLIGHT_YTDLP_ERROR_LINE_PREFIX) ||
    line.includes(HIGHLIGHT_YTDLP_TOO_LARGE_MARK) ||
    line.includes(HIGHLIGHT_YTDLP_FILTERED_MARK);
  return wanted
    ? [...lines, line.slice(0, PROCESS_STDERR_LINE_MAX_CHARS)].slice(-HIGHLIGHT_YTDLP_ERROR_LINES)
    : [...lines];
}

/** The lines of a captured stderr tail. */
export function highlightErrorLines(stderrTail: string): string[] {
  let lines: string[] = [];
  for (const line of stderrTail.split('\n')) lines = keepHighlightErrorLine(lines, line);
  return lines;
}

/**
 * True when YouTube refused this server, so another player client may still answer (the same rule as
 * Live's runner). Never true for another platform.
 */
export function isHighlightYoutubeBlock(watchUrl: string, errorLines: readonly string[]): boolean {
  return (
    isYoutubeWatchUrl(watchUrl) &&
    errorLines.some((line) => YTDLP_YOUTUBE_BLOCKED_PATTERN.test(line))
  );
}

/**
 * The code of a failed run. Unknown text is FAILED: a cause is never guessed. A YouTube run that only
 * says a format is missing was blocked (YouTube withholds formats from servers).
 */
export function highlightYtdlpErrorCode(
  watchUrl: string,
  errorLines: readonly string[],
): HighlightErrorCode {
  const text = errorLines.join('\n');
  if (text.includes(HIGHLIGHT_YTDLP_TOO_LARGE_MARK)) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE;
  }
  if (text.includes(HIGHLIGHT_YTDLP_FILTERED_MARK)) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG;
  }
  const code = HIGHLIGHT_YTDLP_ERROR_RULES.find(([pattern]) =>
    errorLines.some((line) => pattern.test(line)),
  )?.[1];
  const withheld =
    code === HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED &&
    isHighlightYoutubeBlock(watchUrl, errorLines);
  return withheld
    ? HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED
    : (code ?? HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
}

export function isTransientHighlightMediaError(code: HighlightErrorCode): boolean {
  return HIGHLIGHT_TRANSIENT_MEDIA_ERRORS.has(code);
}
