// The only file that touches onnxruntime-node (rules/13). It runs in the aligner process alone,
// never in the service: a native crash or its memory ends with that process.

import { InferenceSession, Tensor } from 'onnxruntime-node';

import { HIGHLIGHT_CTC_VOCABULARY_SIZE } from '../constants/highlight-word-timing.constants';
import type { HighlightCtcModel, HighlightCtcScores } from '../types/highlight-word-timing.types';
import { highlightCtcInput } from '../utilities/highlight-ctc-align.utility';

export class HighlightCtcModelAdapter {
  static async load(path: string, threads: number): Promise<HighlightCtcModel> {
    const session = await InferenceSession.create(path, {
      executionProviders: ['cpu'],
      intraOpNumThreads: threads,
      interOpNumThreads: 1,
      // Idle threads must not spin: the worker shares two CPUs with ffmpeg.
      extra: { session: { intra_op: { allow_spinning: '0' } } },
      logSeverityLevel: 3,
    });
    return async (samples: Float32Array): Promise<HighlightCtcScores> => {
      const input = new Tensor('float32', highlightCtcInput(samples), [1, samples.length]);
      const outputs = await session.run({ [session.inputNames.at(0) ?? 'input_values']: input });
      const output = new Map(Object.entries(outputs)).get(session.outputNames.at(0) ?? 'logits');
      const [, frames, size] = output?.dims ?? [];
      if (!(output?.data instanceof Float32Array) || size !== HIGHLIGHT_CTC_VOCABULARY_SIZE) {
        throw new TypeError('unexpected alignment model output');
      }
      return { logits: output.data, frames: Number(frames) };
    };
  }
}
