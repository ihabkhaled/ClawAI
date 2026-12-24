import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import {
  clampJobLimits,
  frameChunks,
  FrameReader,
  isHeavyEngine,
  isMediaEngine,
  JOB_CONTENT_TYPE,
  type JobHeader,
  jobHeaderSchema,
  type JobReplyHeader,
  REQUEST_TIMEOUT_MS,
} from '@claw/shared-convert';
import { FileErrorCode, type FileJobResult, type FileOp } from '@claw/shared-types';

import type { JobGate } from '../jobs/job-gate';
import { verifyOutputs } from '../jobs/verify-outputs.utility';
import { createJobScratch, removeJobScratch } from '../scratch/job-scratch.utility';
import type { JobScratch, JobSpec } from '../types/job.types';
import type { AdmittedJob, WorkerState } from '../types/server.types';
import { fitName, fitParams } from './fit-reply.utility';

async function reply(
  response: ServerResponse,
  header: JobReplyHeader,
  files: readonly string[] = [],
): Promise<void> {
  response.writeHead(200, { 'content-type': JOB_CONTENT_TYPE });
  await pipeline(Readable.from(frameChunks(header, files)), response);
}

async function receiveInputs(
  reader: FrameReader,
  header: JobHeader,
  scratch: JobScratch,
): Promise<JobSpec> {
  const inputs: JobSpec['inputs'][number][] = [];
  for (const [index, { format, bytes, name }] of header.inputs.entries()) {
    // The worker names every file itself: no name from a user ever reaches a path or a tool.
    const target = path.join(scratch.inputDir, `${String(index)}.${format}`);
    await reader.toFile(target, bytes);
    inputs.push({ path: target, format, bytes, ...(name !== undefined && { name }) });
  }
  await reader.end();
  return {
    engine: header.engine,
    inputs,
    outputFormat: header.outputFormat,
    ops: header.ops as FileOp[],
    limits: clampJobLimits(header.limits),
    settings: header.settings ?? {},
    ...(header.secrets && { secrets: header.secrets }),
    ...(header.locale !== undefined && { locale: header.locale }),
  };
}

async function runJob(
  state: WorkerState,
  spec: JobSpec,
  scratch: JobScratch,
  signal: AbortSignal,
): Promise<FileJobResult> {
  const result = await state.executor.execute(spec, scratch.workDir, signal);
  return verifyOutputs(result, scratch.workDir, spec.limits);
}

/** Cuts off a caller that stalls while it sends or fetches bytes, so it cannot keep a slot. */
async function inTime<T>(request: IncomingMessage, transfer: Promise<T>): Promise<T> {
  const timer = setTimeout(() => {
    request.socket.destroy();
  }, REQUEST_TIMEOUT_MS);
  try {
    return await transfer;
  } finally {
    clearTimeout(timer);
  }
}

async function answer(response: ServerResponse, result: FileJobResult): Promise<void> {
  if (!result.ok) {
    const { errorCode, errorParams } = result;
    // Field by field: only this server may say that a job was turned away.
    await reply(response, {
      ok: false,
      errorCode,
      ...(errorParams && { errorParams: fitParams(errorParams) }),
    });
    return;
  }
  const { lossNotes, missed, info } = result;
  // The paths stay here: the caller gets bytes and names its own files.
  const outputs = result.outputs.map(({ format, bytes, suggestedName, sources }) => ({
    format,
    bytes,
    ...(suggestedName !== undefined && { suggestedName: fitName(suggestedName) }),
    ...(sources !== undefined && { sources }),
  }));
  await reply(
    response,
    {
      ok: true,
      outputs,
      ...(lossNotes && { lossNotes }),
      ...(missed && {
        missed: missed.map((miss) => ({
          ...miss,
          ...(miss.errorParams && { errorParams: fitParams(miss.errorParams) }),
        })),
      }),
      ...(info && { info }),
    },
    result.outputs.map((output) => output.path),
  );
}

async function serveInScratch(state: WorkerState, call: AdmittedJob): Promise<void> {
  const { request, response, reader, header, signal } = call;
  const scratch = await createJobScratch(state.scratchRoot);
  try {
    const spec = await inTime(request, receiveInputs(reader, header, scratch));
    const result = await runJob(state, spec, scratch, signal);
    await inTime(request, answer(response, result));
  } finally {
    await removeJobScratch(scratch.dir);
  }
}

/** A short conversion, a short audio or video one, or a drawn or joined video: three lines that never hold each other up. */
function gateFor(state: WorkerState, engine: JobHeader['engine']): JobGate {
  if (isHeavyEngine(engine)) {
    return state.heavyGate;
  }
  return isMediaEngine(engine) ? state.mediaGate : state.gate;
}

async function serveJob(
  state: WorkerState,
  request: IncomingMessage,
  response: ServerResponse,
  signal: AbortSignal,
): Promise<void> {
  const reader = new FrameReader(request);
  const header = jobHeaderSchema.parse(await inTime(request, reader.header()));
  const { maxInputBytes } = clampJobLimits(header.limits);
  const total = header.inputs.reduce((sum, input) => sum + input.bytes, 0);
  // Refused from the declared sizes, before a byte of input is stored.
  if (total > maxInputBytes) {
    await inTime(request, reader.drain());
    await reply(response, {
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: maxInputBytes, got: total },
    });
    return;
  }
  // The slot comes before the bytes and is kept until they are deleted: the scratch space is small
  // memory, and a line of waiting jobs would fill it for the running ones. A waiting caller keeps
  // its own bytes; if it hangs up meanwhile, that shows when its turn comes.
  const gate = gateFor(state, header.engine);
  const release = await gate.enter(header.queue, signal);
  if (release === null) {
    await inTime(request, reader.drain());
    await reply(response, { ok: false, errorCode: FileErrorCode.BUSY, turnedAway: true });
    return;
  }
  try {
    await serveInScratch(state, { request, response, reader, header, signal });
  } finally {
    release();
  }
}

/** One job: wait for a slot, receive into its own scratch, run, verify, answer, delete everything. */
export async function handleJob(
  state: WorkerState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const controller = new AbortController();
  // The caller hanging up cancels the job.
  response.once('close', () => {
    controller.abort();
  });
  try {
    await serveJob(state, request, response, controller.signal);
  } catch (error: unknown) {
    // The error name only: a message may quote bytes of the file.
    state.logger.warn({ reason: error instanceof Error ? error.name : 'unknown' }, 'job rejected');
    if (!response.headersSent && !response.destroyed) {
      response.writeHead(400, { connection: 'close' }).end();
    }
  }
}
