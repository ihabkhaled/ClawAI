import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  encodeHeader,
  JOB_CONTENT_TYPE,
  type JobHeader,
  type JobReplyHeader,
} from '@claw/shared-convert';

export type WorkerCall = { header: JobHeader; inputs: Buffer[] };
/** What the worker answers. `null` never answers, a number is an HTTP status. */
export type WorkerAnswer = { header: JobReplyHeader; files?: Buffer[] } | number | null;

export type FakeWorker = {
  url: string;
  calls: WorkerCall[];
  /** Resolved when a job whose caller hung up was seen to end. */
  hangups: number;
  answer: (call: WorkerCall) => WorkerAnswer | Promise<WorkerAnswer>;
  close: () => Promise<void>;
};

async function readCall(body: AsyncIterable<Buffer>): Promise<WorkerCall> {
  const chunks: Buffer[] = [];
  for await (const chunk of body) {
    chunks.push(chunk);
  }
  const whole = Buffer.concat(chunks);
  let offset = 4 + whole.readUInt32BE();
  const header = JSON.parse(whole.toString('utf8', 4, offset)) as JobHeader;
  const inputs = header.inputs.map(({ bytes }) => {
    const piece = whole.subarray(offset, offset + bytes);
    offset += bytes;
    return piece;
  });
  return { header, inputs };
}

/** The worker's side of the real job protocol, over real HTTP; only the engine is made up. */
export async function startFakeWorker(): Promise<FakeWorker> {
  const worker: FakeWorker = {
    url: '',
    calls: [],
    hangups: 0,
    answer: () => null,
    close: () => Promise.resolve(),
  };
  const server = createServer((request, response) => {
    void (async () => {
      const call = await readCall(request);
      worker.calls.push(call);
      response.once('close', () => {
        worker.hangups += response.writableFinished ? 0 : 1;
      });
      const answer = await worker.answer(call);
      if (answer === null) {
        return;
      }
      if (typeof answer === 'number') {
        response.writeHead(answer).end();
        return;
      }
      const body = Buffer.concat([encodeHeader(answer.header), ...(answer.files ?? [])]);
      response.writeHead(200, { 'content-type': JOB_CONTENT_TYPE }).end(body);
    })().catch(() => response.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  worker.url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  worker.close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return worker;
}
