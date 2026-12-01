// One request inside the aligner process: score the audio, then place the words on it.

import { highlightAlignRequestSchema } from '../schemas/highlight-word-timing.schema';
import type { HighlightAlignReply, HighlightCtcModel } from '../types/highlight-word-timing.types';
import { alignHighlightCtc } from './highlight-ctc-align.utility';

/**
 * Null for a message that is not a request. Any model error answers `failed`: its text is never
 * sent back or logged, because it can carry the words that were being aligned.
 */
export async function answerHighlightAlignRequest(
  message: unknown,
  model: () => Promise<HighlightCtcModel>,
): Promise<HighlightAlignReply | null> {
  const parsed = highlightAlignRequestSchema.safeParse(message);
  if (!parsed.success) return null;
  const { id, samples, tokens } = parsed.data;
  try {
    const score = await model();
    const { logits, frames } = await score(samples);
    return { id, failed: false, words: alignHighlightCtc(logits, frames, tokens) };
  } catch {
    return { id, failed: true, words: null };
  }
}
