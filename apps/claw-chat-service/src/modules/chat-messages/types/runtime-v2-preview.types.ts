import type { AnswerPreviewSink } from './answer-preview.types';

/** One paid call's live preview. */
export type RuntimeV2Preview = {
  sink: AnswerPreviewSink;
  /** Resolves when every preview write has finished. */
  close: () => Promise<void>;
};
