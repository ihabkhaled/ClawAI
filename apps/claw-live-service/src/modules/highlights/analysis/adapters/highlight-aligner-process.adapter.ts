import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Injectable } from '@nestjs/common';

import {
  HIGHLIGHT_WORD_TIMING_HEAP_MB,
  HIGHLIGHT_WORD_TIMING_MODEL_PATH,
} from '../constants/highlight-word-timing.constants';
import type { HighlightAlignerChild } from '../types/highlight-word-timing.types';

/** Starts the aligner process: a fixed script and a fixed model path, nothing from a request. */
@Injectable()
export class HighlightAlignerProcessAdapter {
  isInstalled(): boolean {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a constant path in the image
    return existsSync(HIGHLIGHT_WORD_TIMING_MODEL_PATH);
  }

  spawn(): HighlightAlignerChild {
    const script = fileURLToPath(
      new URL('../processes/highlight-word-aligner.process.js', import.meta.url),
    );
    const child = fork(script, [HIGHLIGHT_WORD_TIMING_MODEL_PATH], {
      // Empty: no token, key or database address reaches the process that loads the model.
      env: {},
      execArgv: [`--max-old-space-size=${String(HIGHLIGHT_WORD_TIMING_HEAP_MB)}`],
      serialization: 'advanced',
      // Its output is dropped: an error text could carry the words being aligned.
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    return {
      send: (request): boolean => {
        if (!child.connected) return false;
        // `send` answers false for a large message that is still delivered (a piece's audio is
        // hundreds of kilobytes), so only its callback says whether the write failed.
        child.send(request, (error) => {
          if (error !== null) child.kill('SIGKILL');
        });
        return true;
      },
      onReply: (listener): void => {
        child.on('message', listener);
      },
      onExit: (listener): void => {
        let ended = false;
        const once = (): void => {
          if (!ended) listener();
          ended = true;
        };
        child.once('exit', once);
        child.on('error', once);
      },
      kill: (): void => {
        child.kill('SIGKILL');
      },
    };
  }
}
