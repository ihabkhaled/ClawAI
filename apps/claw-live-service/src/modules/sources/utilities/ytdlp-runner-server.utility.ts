import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { BoundedProcessError, runBoundedProcess } from '../../../common/utilities/process.utility';
import {
  YTDLP_RUNNER_HEALTH_PATH,
  YTDLP_RUNNER_MAX_CONCURRENT,
  YTDLP_RUNNER_MAX_FILE_BYTES,
  YTDLP_RUNNER_MAX_FILES,
  YTDLP_RUNNER_MAX_REQUEST_BYTES,
  YTDLP_RUNNER_MAX_STDERR_LINES,
  YTDLP_RUNNER_RUN_PATH,
  YTDLP_RUNNER_SCRATCH_PREFIXES,
  YTDLP_RUNNER_SKIPPED_FILE_PATTERN,
  YTDLP_RUNNER_WORK_PREFIX,
} from '../constants/ytdlp-runner.constants';
import {
  type YtdlpRunReply,
  type YtdlpRunRequest,
  ytdlpRunRequestSchema,
} from '../dto/ytdlp-runner.dto';
import type { EgressTarget } from '../types/egress.types';
import type { YtdlpRunnerFile, YtdlpRunnerServer } from '../types/ytdlp-runner.types';

/**
 * The whole service of the `video-downloader` container: one yt-dlp run per request, in a folder of
 * its own that is deleted when the answer is sent. It runs nothing but `command` (yt-dlp), reads no
 * configuration and holds no secret, so a bug in yt-dlp reaches an empty box. A caller that hangs
 * up kills the run. It logs nothing: arguments carry links.
 */
export async function startYtdlpRunnerServer(
  listen: EgressTarget,
  command: readonly [string, ...string[]],
): Promise<YtdlpRunnerServer> {
  let running = 0;
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === YTDLP_RUNNER_HEALTH_PATH) {
      response.writeHead(200).end('ok');
      return;
    }
    if (request.method !== 'POST' || request.url !== YTDLP_RUNNER_RUN_PATH) {
      response.writeHead(404).end();
      return;
    }
    if (running >= YTDLP_RUNNER_MAX_CONCURRENT) {
      response.writeHead(503).end();
      return;
    }
    running += 1;
    void answer(request, response, command)
      .catch(() => response.destroy())
      .finally(() => (running -= 1));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(listen.port, listen.host, () => resolve());
  });
  const bound = server.address();
  return {
    port: typeof bound === 'object' && bound !== null ? bound.port : listen.port,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/**
 * Deletes the leftovers of killed runs in `directory` (our run folders and yt-dlp's unpacked files,
 * nothing else) that have not changed for `olderThanMs`.
 */
export async function sweepScratch(directory: string, olderThanMs: number): Promise<void> {
  const before = Date.now() - olderThanMs;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- this container's scratch folder
  for (const name of await readdir(directory)) {
    if (!YTDLP_RUNNER_SCRATCH_PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
    const path = join(directory, name);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- an entry of that folder, link not followed
    const entry = await lstat(path).catch(() => null);
    if (entry === null || entry.mtimeMs > before) continue;
    await rm(path, { recursive: true, force: true });
  }
}

async function answer(
  request: IncomingMessage,
  response: ServerResponse,
  command: readonly [string, ...string[]],
): Promise<void> {
  const parsed = ytdlpRunRequestSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    response.writeHead(400).end();
    return;
  }
  const hungUp = new AbortController();
  response.on('close', () => hungUp.abort());
  const work = await mkdtemp(join(tmpdir(), YTDLP_RUNNER_WORK_PREFIX));
  try {
    const reply = await run(parsed.data, command, work, hungUp.signal);
    await send(response, reply, work);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** The request body as JSON; undefined when it is too large or not JSON. */
async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > YTDLP_RUNNER_MAX_REQUEST_BYTES) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
}

async function run(
  request: YtdlpRunRequest,
  command: readonly [string, ...string[]],
  work: string,
  signal: AbortSignal,
): Promise<YtdlpRunReply> {
  const { directory, input } = request;
  const inputPath = input === undefined ? undefined : join(work, input.name);
  if (input !== undefined && inputPath !== undefined) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the run's own temp directory
    await writeFile(inputPath, Buffer.from(input.content, 'base64'));
  }
  const args = request.args.map((argument) => {
    if (inputPath !== undefined && argument === input?.path) return inputPath;
    return argument === directory ? work : argument;
  });
  const stderrLines: string[] = [];
  const [binary, ...leading] = command;
  try {
    const result = await runBoundedProcess(binary, [...leading, ...args], {
      timeoutMs: request.timeoutMs,
      maxOutputBytes: request.maxOutputBytes,
      stallTimeoutMs: request.stallTimeoutMs,
      signal,
      onStderrLine: (line) => {
        stderrLines.push(line);
        if (stderrLines.length > YTDLP_RUNNER_MAX_STDERR_LINES) stderrLines.shift();
      },
    });
    // yt-dlp prints the files it wrote: give the caller its own folder's name back.
    const printed = result.stdout.toString('utf8');
    const stdout =
      directory === undefined ? result.stdout : Buffer.from(printed.replaceAll(work, directory));
    return {
      errorCode: null,
      exitCode: result.exitCode,
      stdout: stdout.toString('base64'),
      stderrTail: result.stderrTail,
      stderrLines,
      files: directory === undefined ? [] : await producedFiles(work, input?.name),
    };
  } catch (error: unknown) {
    if (!(error instanceof BoundedProcessError)) throw error;
    return {
      errorCode: error.code,
      exitCode: null,
      stdout: '',
      stderrTail: '',
      stderrLines,
      files: [],
    };
  }
}

/** The finished regular files of the run (never a link), within the caps. */
async function producedFiles(work: string, inputName?: string): Promise<YtdlpRunnerFile[]> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the run's own temp directory
  const entries = await readdir(work, { withFileTypes: true });
  const files: YtdlpRunnerFile[] = [];
  let total = 0;
  for (const entry of entries) {
    if (!entry.isFile() || entry.name === inputName) continue;
    if (YTDLP_RUNNER_SKIPPED_FILE_PATTERN.test(entry.name)) continue;
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a regular file of that directory
    const { size } = await stat(join(work, entry.name));
    total += size;
    if (total > YTDLP_RUNNER_MAX_FILE_BYTES || files.length >= YTDLP_RUNNER_MAX_FILES) break;
    files.push({ name: entry.name, size });
  }
  return files;
}

async function send(response: ServerResponse, reply: YtdlpRunReply, work: string): Promise<void> {
  if (response.destroyed) return;
  response.writeHead(200, { 'content-type': 'application/octet-stream' });
  response.write(`${JSON.stringify(reply)}\n`);
  for (const file of reply.files) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a regular file of that directory
    await pipeline(createReadStream(join(work, file.name)), response, { end: false });
  }
  response.end();
}
