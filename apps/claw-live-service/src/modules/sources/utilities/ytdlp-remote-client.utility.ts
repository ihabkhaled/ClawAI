import { open, readFile } from 'node:fs/promises';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { basename, join } from 'node:path';

import type {
  BoundedProcessOptions,
  BoundedProcessResult,
} from '../../../common/utilities/process.types';
import { BoundedProcessError } from '../../../common/utilities/process.utility';
import {
  YTDLP_INFO_ARG,
  YTDLP_PATHS_ARG,
  YTDLP_RUNNER_MAX_FILE_BYTES,
  YTDLP_RUNNER_RUN_PATH,
  YTDLP_RUNNER_TRANSFER_GRACE_MS,
} from '../constants/ytdlp-runner.constants';
import {
  type YtdlpRunReply,
  ytdlpRunReplySchema,
  type YtdlpRunRequest,
} from '../dto/ytdlp-runner.dto';
import type { YtdlpRemoteTarget } from '../types/ytdlp-runner.types';

/**
 * `runBoundedProcess` for yt-dlp, run in the `video-downloader` container. Same options, same result,
 * same error codes; the files it writes come back into the caller's own folder. The downloader is
 * treated as hostile: names are plain file names, sizes and output are capped here too. There is no
 * local fallback: when it cannot be reached, nothing runs.
 */
export async function runRemoteYtdlp(
  remote: YtdlpRemoteTarget,
  args: readonly string[],
  options: BoundedProcessOptions,
): Promise<BoundedProcessResult> {
  const body = await runRequest(args, options);
  const deadline = AbortSignal.timeout(options.timeoutMs + YTDLP_RUNNER_TRANSFER_GRACE_MS);
  const signal =
    options.signal === undefined ? deadline : AbortSignal.any([options.signal, deadline]);
  try {
    const response = await post(remote, body, signal);
    return await receive(response, body.directory, options);
  } catch (error: unknown) {
    if (options.signal?.aborted === true) throw new BoundedProcessError('PROCESS_ABORTED');
    if (deadline.aborted) throw new BoundedProcessError('PROCESS_TIMEOUT');
    if (error instanceof BoundedProcessError) throw error;
    throw new BoundedProcessError('PROCESS_SPAWN_FAILED');
  }
}

async function runRequest(
  args: readonly string[],
  options: BoundedProcessOptions,
): Promise<YtdlpRunRequest> {
  const after = (flag: string): string | undefined => {
    const index = args.indexOf(flag);
    return index === -1 ? undefined : args[index + 1];
  };
  const info = after(YTDLP_INFO_ARG);
  const input =
    info === undefined
      ? undefined
      : // eslint-disable-next-line security/detect-non-literal-fs-filename -- the file this service wrote for the run
        { path: info, name: basename(info), content: (await readFile(info)).toString('base64') };
  return {
    args: [...args],
    timeoutMs: options.timeoutMs,
    maxOutputBytes: options.maxOutputBytes,
    stallTimeoutMs: options.stallTimeoutMs,
    directory: after(YTDLP_PATHS_ARG),
    input,
  };
}

function post(
  remote: YtdlpRemoteTarget,
  body: YtdlpRunRequest,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(new URL(YTDLP_RUNNER_RUN_PATH, remote.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      agent: false,
      signal,
    });
    outgoing.on('response', resolve);
    outgoing.on('error', reject);
    outgoing.end(JSON.stringify(body));
  });
}

/** Reads the header line, then writes each file's bytes into `directory`. */
async function receive(
  response: IncomingMessage,
  directory: string | undefined,
  options: BoundedProcessOptions,
): Promise<BoundedProcessResult> {
  if (response.statusCode !== 200) {
    response.destroy();
    throw new BoundedProcessError('PROCESS_SPAWN_FAILED');
  }
  const chunks = (response as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
  const { reply, rest } = await readHeader(chunks, options.maxOutputBytes);
  const stdout = Buffer.from(reply.stdout, 'base64');
  if (stdout.length > options.maxOutputBytes) {
    throw new BoundedProcessError('PROCESS_OUTPUT_TOO_LARGE');
  }
  await receiveFiles(reply, rest, chunks, directory);
  replayLines(reply.stderrLines, options);
  if (reply.errorCode !== null) throw new BoundedProcessError(reply.errorCode);
  return { exitCode: reply.exitCode, stdout, stderrTail: reply.stderrTail };
}

async function readHeader(
  chunks: AsyncIterator<Buffer>,
  maxOutputBytes: number,
): Promise<{ reply: YtdlpRunReply; rest: Buffer }> {
  // Base64 of the output cap, plus room for stderr and the file list.
  const cap = maxOutputBytes * 2 + 4 * 1024 * 1024;
  const parts: Buffer[] = [];
  let size = 0;
  for (;;) {
    const next = await chunks.next();
    if (next.done === true) throw new BoundedProcessError('PROCESS_SPAWN_FAILED');
    const end = next.value.indexOf('\n');
    parts.push(end === -1 ? next.value : next.value.subarray(0, end));
    size += next.value.length;
    if (end !== -1) {
      const reply = ytdlpRunReplySchema.parse(JSON.parse(Buffer.concat(parts).toString('utf8')));
      return { reply, rest: next.value.subarray(end + 1) };
    }
    if (size > cap) throw new BoundedProcessError('PROCESS_OUTPUT_TOO_LARGE');
  }
}

async function receiveFiles(
  reply: YtdlpRunReply,
  first: Buffer,
  chunks: AsyncIterator<Buffer>,
  directory: string | undefined,
): Promise<void> {
  const total = reply.files.reduce((sum, file) => sum + file.size, 0);
  if (reply.files.length === 0) return;
  if (directory === undefined || total > YTDLP_RUNNER_MAX_FILE_BYTES) {
    throw new BoundedProcessError('PROCESS_OUTPUT_TOO_LARGE');
  }
  let buffered = first;
  for (const file of reply.files) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the caller's folder and a checked plain name
    const handle = await open(join(directory, file.name), 'w');
    try {
      let left = file.size;
      while (left > 0) {
        if (buffered.length === 0) {
          const next = await chunks.next();
          if (next.done === true) throw new BoundedProcessError('PROCESS_SPAWN_FAILED');
          buffered = next.value;
        }
        const part = buffered.subarray(0, left);
        buffered = buffered.subarray(part.length);
        left -= part.length;
        await handle.write(part);
      }
    } finally {
      await handle.close();
    }
  }
}

/** The caller's line callback, after the fact; one that throws fails the run, as it does locally. */
function replayLines(lines: readonly string[], options: BoundedProcessOptions): void {
  const { onStderrLine } = options;
  if (onStderrLine === undefined) return;
  try {
    for (const line of lines) onStderrLine(line);
  } catch {
    throw new BoundedProcessError('PROCESS_CALLBACK_FAILED');
  }
}
