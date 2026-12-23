import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

import { FRAME_PREFIX_BYTES, MAX_HEADER_BYTES } from './protocol.constants';

/** `[uint32 BE header length][header JSON][file 1 bytes][file 2 bytes]...` */
export function encodeHeader(header: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(header), 'utf8');
  const prefix = Buffer.alloc(FRAME_PREFIX_BYTES);
  prefix.writeUInt32BE(json.length);
  return Buffer.concat([prefix, json]);
}

export async function* frameChunks(
  header: unknown,
  filePaths: readonly string[],
): AsyncGenerator<Buffer> {
  yield encodeHeader(header);
  for (const filePath of filePaths) {
    yield* createReadStream(filePath) as AsyncIterable<Buffer>;
  }
}

/** Reads a frame piece by piece and never holds more than one chunk beyond what was asked. */
export class FrameReader {
  private readonly iterator: AsyncIterator<Buffer | Uint8Array>;
  private pending: Buffer = Buffer.alloc(0);

  public constructor(source: AsyncIterable<Buffer | Uint8Array>) {
    this.iterator = source[Symbol.asyncIterator]();
  }

  /** The parsed header. Throws on a short, oversized or non-JSON header. */
  public async header(): Promise<unknown> {
    const length = (await this.take(FRAME_PREFIX_BYTES)).readUInt32BE();
    if (length === 0 || length > MAX_HEADER_BYTES) {
      throw new Error('bad header length');
    }
    return JSON.parse((await this.take(length)).toString('utf8')) as unknown;
  }

  /** Writes exactly `bytes` bytes to a new file. Throws when the body is shorter. */
  public async toFile(filePath: string, bytes: number): Promise<void> {
    await pipeline(this.chunks(bytes), createWriteStream(filePath, { flags: 'wx', mode: 0o600 }));
  }

  /** Throws when bytes are left over: sizes that do not add up mean a broken or hostile frame. */
  public async end(): Promise<void> {
    if (this.pending.length > 0 || (await this.fill())) {
      throw new Error('trailing bytes');
    }
  }

  /**
   * Reads what is left and drops it. For an answer given before the body was read: closing a connection
   * with bytes on the way resets it, and the other side may lose the answer.
   */
  public async drain(): Promise<void> {
    while (await this.fill()) {
      this.pending = Buffer.alloc(0);
    }
  }

  private async *chunks(bytes: number): AsyncGenerator<Buffer> {
    let left = bytes;
    while (left > 0) {
      if (this.pending.length === 0 && !(await this.fill())) {
        throw new Error('truncated body');
      }
      const piece = this.pending.subarray(0, left);
      this.pending = this.pending.subarray(piece.length);
      left -= piece.length;
      yield piece;
    }
  }

  private async take(bytes: number): Promise<Buffer> {
    const pieces: Buffer[] = [];
    for await (const piece of this.chunks(bytes)) {
      pieces.push(piece);
    }
    return Buffer.concat(pieces);
  }

  private async fill(): Promise<boolean> {
    let next = await this.iterator.next();
    while (next.done !== true && next.value.length === 0) {
      next = await this.iterator.next();
    }
    if (next.done === true) {
      return false;
    }
    this.pending = Buffer.from(next.value);
    return true;
  }
}
