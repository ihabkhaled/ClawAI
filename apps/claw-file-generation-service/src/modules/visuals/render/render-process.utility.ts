/* oxlint-disable security/detect-non-literal-fs-filename -- the path is our own script beside this file */
import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { FileErrorCode } from '@claw/shared-types';

import { MEMORY_POLL_MS } from '../constants/visual.constants';
import { VisualCheck } from '../enums/visual.enum';
import type { RenderReply, RenderRequest } from '../types/visual.types';
import { VisualError } from '../utilities/visual-error.utility';
import { residentMb } from './resident-memory.utility';

/**
 * Run one render in its own process, with a clean environment: killed on timeout, on abort, or when it
 * holds more than `maxProcessMb`. Typst and resvg are native, so the heap flag does not bound them.
 */
export function renderInProcess(
  request: RenderRequest,
  options: {
    timeoutMs: number;
    memoryMb: number;
    maxProcessMb: number;
    signal?: AbortSignal | undefined;
  },
): Promise<Extract<RenderReply, { ok: true }>> {
  const built = fileURLToPath(new URL('render-child.js', import.meta.url));
  // Tests run from source, where Node strips the types itself.
  const script = existsSync(built)
    ? built
    : fileURLToPath(new URL('render-child.ts', import.meta.url));
  return new Promise((resolve, reject) => {
    const failure = (code: FileErrorCode): VisualError => new VisualError(code, VisualCheck.RENDER);
    if (options.signal?.aborted === true) {
      reject(failure(FileErrorCode.CONVERSION_FAILED));
      return;
    }
    const child = fork(script, [], {
      execArgv: [`--max-old-space-size=${String(options.memoryMb)}`],
      env: {
        NODE_ENV: process.env['NODE_ENV'] ?? 'production',
        SystemRoot: process.env['SystemRoot'],
      },
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    let settled = false;
    const finish = (reply: RenderReply, code = FileErrorCode.CONVERSION_FAILED): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      clearInterval(watch);
      options.signal?.removeEventListener('abort', abort);
      child.kill('SIGKILL');
      if (reply.ok) {
        resolve(reply);
      } else {
        reject(failure(code));
      }
    };
    const abort = (): void => {
      finish({ ok: false });
    };
    const timer = setTimeout(() => {
      finish({ ok: false }, FileErrorCode.TIMEOUT);
    }, options.timeoutMs);
    const watch = setInterval(() => {
      if (residentMb(child.pid) > options.maxProcessMb) {
        abort();
      }
    }, MEMORY_POLL_MS);
    options.signal?.addEventListener('abort', abort, { once: true });
    child.once('message', (reply: RenderReply) => {
      finish(reply);
    });
    child.once('error', abort);
    child.once('exit', abort);
    child.send(request);
  });
}
