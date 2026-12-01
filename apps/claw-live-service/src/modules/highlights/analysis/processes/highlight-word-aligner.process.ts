// The aligner process (ADR-247): started by HighlightWordAlignerService with an empty environment,
// so it holds no secret. It gets decoded audio samples and words over IPC and answers with times.
// It reads one file (the model), opens no socket and ends when its parent goes away.

import { HighlightCtcModelAdapter } from '../adapters/highlight-ctc-model.adapter';
import { HIGHLIGHT_WORD_TIMING_THREADS } from '../constants/highlight-word-timing.constants';
import type { HighlightCtcModel } from '../types/highlight-word-timing.types';
import { answerHighlightAlignRequest } from '../utilities/highlight-align-request.utility';

const modelPath = process.argv.at(2) ?? '';
let loading: Promise<HighlightCtcModel> | null = null;

function model(): Promise<HighlightCtcModel> {
  loading ??= HighlightCtcModelAdapter.load(modelPath, HIGHLIGHT_WORD_TIMING_THREADS);
  return loading;
}

async function answer(message: unknown): Promise<void> {
  const reply = await answerHighlightAlignRequest(message, model);
  if (reply !== null) process.send?.(reply);
}

process.on('message', (message: unknown) => void answer(message));
process.on('disconnect', () => process.exit(0));
