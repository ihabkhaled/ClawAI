import {
  HIGHLIGHT_CLAMD_CLEAN_LINE,
  HIGHLIGHT_CLAMD_FOUND_LINE,
  HIGHLIGHT_CLAMD_LIMIT_LINE,
} from '../constants/highlight-upload-check.constants';
import { HighlightClamdReply } from '../enums/highlight-clamd-reply.enum';

/** Strict: only the two known lines count. The signature is never returned. */
export function parseHighlightClamdReply(raw: string): HighlightClamdReply {
  const line = raw.replaceAll('\0', '').trim();
  if (HIGHLIGHT_CLAMD_CLEAN_LINE.test(line)) return HighlightClamdReply.CLEAN;
  // A scan limit comes first: clamd reports it as a FOUND, but it is not an infection.
  if (HIGHLIGHT_CLAMD_LIMIT_LINE.test(line)) return HighlightClamdReply.LIMIT_EXCEEDED;
  if (HIGHLIGHT_CLAMD_FOUND_LINE.test(line)) return HighlightClamdReply.INFECTED;
  return HighlightClamdReply.NO_VERDICT;
}
