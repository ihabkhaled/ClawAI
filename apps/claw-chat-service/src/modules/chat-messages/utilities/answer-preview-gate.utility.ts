import {
  ANSWER_PREVIEW_HOLDBACK_CHARS,
  ANSWER_PREVIEW_MAX_CHARS,
  ANSWER_PREVIEW_STOP_PATTERN,
} from '../constants/answer-preview.constants';

/**
 * Decides which part of a growing answer is safe to show. It stops for good at the first sign of a tool request or
 * of inline reasoning, keeps the newest characters back until more arrive, and never passes its size limit.
 */
export class AnswerPreviewGate {
  private written = '';
  private sent = 0;
  private closed = false;

  push(delta: string): void {
    if (this.closed || this.written.length > ANSWER_PREVIEW_MAX_CHARS) return;
    this.written += delta;
  }

  /** The next safe piece not shown yet; empty when there is none. */
  take(): string {
    if (this.closed) return '';
    const marker = ANSWER_PREVIEW_STOP_PATTERN.exec(this.written);
    let end = marker?.index ?? this.written.length - ANSWER_PREVIEW_HOLDBACK_CHARS;
    end = Math.min(end, ANSWER_PREVIEW_MAX_CHARS);
    // Never split a surrogate pair.
    const last = this.written.charCodeAt(end - 1);
    if (last >= 0xd8_00 && last <= 0xdb_ff) end -= 1;
    this.closed = marker !== null || end >= ANSWER_PREVIEW_MAX_CHARS;
    if (end <= this.sent) return '';
    const piece = this.written.slice(this.sent, end);
    this.sent = end;
    return piece;
  }
}
