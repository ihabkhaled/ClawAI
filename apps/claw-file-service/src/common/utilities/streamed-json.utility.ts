import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { Logger } from '@nestjs/common';
import { type Response } from 'express';
import { JSON_CONTENT_TYPE } from '../constants/streamed-json.constants';
import { sendStoredFile } from './file-storage.utility';

const logger = new Logger('StreamedJsonUtility');

/** Base64 of a byte stream, piece by piece: whole groups of three bytes, the rest carried over. */
async function* base64Pieces(source: Readable): AsyncGenerator<string> {
  let carried = Buffer.alloc(0);
  for await (const piece of source) {
    const bytes = Buffer.concat([carried, piece as Buffer]);
    const wholeGroups = bytes.length - (bytes.length % 3);
    carried = bytes.subarray(wholeGroups);
    if (wholeGroups > 0) {
      yield bytes.toString('base64', 0, wholeGroups);
    }
  }
  if (carried.length > 0) {
    yield carried.toString('base64');
  }
}

async function* jsonEndingInBase64(prefix: string, source: Readable): AsyncGenerator<string> {
  yield prefix;
  yield* base64Pieces(source);
  yield '"}';
}

/**
 * Sends `payload` as a JSON object with one more field, `field`, holding the base64 of `source`.
 * The bytes are encoded as they are read and are never held whole. `sourceBytes` must be the exact
 * length of `source`: it sets Content-Length, so a short or failed read breaks the response
 * instead of passing as a smaller file. A reader who leaves is logged, not an error.
 */
export async function sendJsonWithBase64Field(
  res: Response,
  payload: object,
  field: string,
  source: Readable,
  sourceBytes: number,
): Promise<void> {
  const head = JSON.stringify(payload).slice(0, -1);
  const separator = head === '{' ? '' : ',';
  const prefix = `${head}${separator}${JSON.stringify(field)}:"`;
  const encodedBytes = 4 * Math.ceil(sourceBytes / 3);
  res.status(200);
  res.setHeader('Content-Type', JSON_CONTENT_TYPE);
  res.setHeader('Content-Length', String(Buffer.byteLength(prefix) + encodedBytes + 2));
  // A reader who leaves while the file is mid-read must end the read too: otherwise the encoder
  // waits on it, the send never returns and its place in the memory budget is never given back.
  const stopReading = (): void => {
    source.destroy();
  };
  res.once('close', stopReading);
  try {
    await sendStoredFile(Readable.from(jsonEndingInBase64(prefix, source)), res);
  } finally {
    res.off('close', stopReading);
    source.destroy();
  }
}

/**
 * `res.json`, then waits until the reader has the whole answer (or has left), so whatever holds
 * memory for it is released only then.
 */
export async function sendJsonAndWait(res: Response, payload: object): Promise<void> {
  res.status(200).json(payload);
  try {
    await finished(res);
  } catch (error: unknown) {
    // The reader left first: the memory is free either way, and the headers are already sent.
    logger.debug(
      `sendJsonAndWait: not completed — ${error instanceof Error ? error.message : 'unknown'}`,
    );
  }
}
