import { request } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { FileErrorCode } from '@claw/shared-types';

import { frameChunks, FrameReader } from '../protocol/frame.utility';
import { jobReplySchema } from '../protocol/job-reply.schema';
import {
  JOB_CONTENT_TYPE,
  REQUEST_TIMEOUT_MS,
  WORKER_JOBS_PATH,
} from '../protocol/protocol.constants';
import type { JobHeader } from '../protocol/protocol.types';
import type { JobCall, JobReply } from './client.types';

function refused(errorCode: FileErrorCode, isTurnedAway = false): JobReply {
  return { header: { ok: false, errorCode, ...(isTurnedAway && { turnedAway: true }) }, files: [] };
}

async function receive(body: AsyncIterable<Buffer>, call: JobCall): Promise<JobReply> {
  const reader = new FrameReader(body);
  const header = jobReplySchema.parse(await reader.header());
  const files: string[] = [];
  if (header.ok) {
    const { maxOutputBytes, maxOutputFiles } = call.header.limits;
    const total = header.outputs.reduce((sum, output) => sum + output.bytes, 0);
    if (total > maxOutputBytes || header.outputs.length > maxOutputFiles) {
      throw new Error('the worker answered above the limits of the job');
    }
    for (const [index, output] of header.outputs.entries()) {
      const target = path.join(call.outputDir, `${String(index)}.${output.format}`);
      await reader.toFile(target, output.bytes);
      files.push(target);
    }
  }
  await reader.end();
  return { header, files };
}

function exchange(call: JobCall, signal: AbortSignal): Promise<JobReply> {
  return new Promise((resolve, reject) => {
    let isConnected = false;
    const outgoing = request(
      new URL(WORKER_JOBS_PATH, call.baseUrl),
      // A connection of its own: a kept one may be closing because of the job before (cancelled, refused).
      { method: 'POST', agent: false, headers: { 'content-type': JOB_CONTENT_TYPE }, signal },
      (incoming) => {
        if (incoming.statusCode !== 200) {
          incoming.resume();
          resolve(refused(FileErrorCode.ENGINE_UNAVAILABLE));
          return;
        }
        receive(incoming, call).then(resolve, reject);
      },
    );
    outgoing.once('socket', (socket) => {
      isConnected = !socket.connecting;
      socket.once('connect', () => {
        isConnected = true;
      });
    });
    outgoing.once('error', (error) => {
      if (isConnected || signal.aborted) {
        // The worker may have had the job by then, and died of it.
        reject(error);
        return;
      }
      resolve(refused(FileErrorCode.ENGINE_UNAVAILABLE, true));
    });
    // A write that fails after the worker already answered must not hide that answer.
    pipeline(Readable.from(frameChunks(call.header, call.inputPaths)), outgoing).catch(() => null);
  });
}

/** The longest an honest worker can take: receive the bytes, wait for a slot, run, send back. */
export function jobCallTimeoutMs(header: JobHeader): number {
  return header.queue.queueWaitMs + header.limits.timeoutMs + REQUEST_TIMEOUT_MS;
}

/**
 * The caller's side of the job protocol. Inputs must be scanned and owner-checked before this is
 * called, and the outputs verified and scanned before they are stored (rules/73). A worker that is
 * down, answers nonsense or never answers is an error code; only the caller's own abort rejects.
 */
export async function sendJob(call: JobCall): Promise<JobReply> {
  const deadline = AbortSignal.timeout(jobCallTimeoutMs(call.header));
  const signal = call.signal ? AbortSignal.any([call.signal, deadline]) : deadline;
  try {
    return await exchange(call, signal);
  } catch (error: unknown) {
    if (call.signal?.aborted === true) {
      throw error;
    }
    return refused(deadline.aborted ? FileErrorCode.TIMEOUT : FileErrorCode.ENGINE_UNAVAILABLE);
  }
}
