/* eslint-disable security/detect-non-literal-fs-filename -- every path here is this service's own configured log path, never request input. */
import { open, stat, type FileHandle } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';

import { LineSplitter } from './line-splitter';

/** One read from disk. A backlog of any size is taken in pieces this big, never as one string. */
const CHUNK_BYTES = 256 * 1024;
/** How much one `read` call takes before it hands control back. */
const DEFAULT_BYTES_PER_READ = 4 * 1024 * 1024;

export interface FollowSink {
  onLine: (line: string) => void;
  /** The same file got shorter (truncated in place). */
  onTruncate?: (previousSize: number, newSize: number) => void;
  /** Reported once per distinct problem, not on every try. */
  onError?: (error: unknown) => void;
}

export interface FileFollower {
  /** Reads what is new. Resolves true when there is more waiting. */
  read(sink: FollowSink, maxBytes?: number): Promise<boolean>;
  close(): Promise<void>;
}

interface OpenFile {
  handle: FileHandle;
  device: bigint;
  inode: bigint;
}

class Follower implements FileFollower {
  private current: OpenFile | null = null;
  private offset = 0;
  /** False until the first look: only a file that already existed then is read from its end. */
  private looked = false;
  private busy = false;
  private closed = false;
  private lastError: string | null = null;
  private decoder = new StringDecoder('utf8');
  private readonly lines = new LineSplitter();

  constructor(
    private readonly filePath: string,
    private readonly fromEnd: boolean,
  ) {}

  async read(sink: FollowSink, maxBytes: number = DEFAULT_BYTES_PER_READ): Promise<boolean> {
    if (this.busy || this.closed) return false;
    this.busy = true;
    try {
      return await this.advance(sink, maxBytes);
    } catch (error) {
      this.report(sink, error);
      return false;
    } finally {
      this.busy = false;
      if (this.closed) await this.release();
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (!this.busy) await this.release();
  }

  private async advance(sink: FollowSink, maxBytes: number): Promise<boolean> {
    if (!this.current && !(await this.openFirst(sink))) return false;
    let budget = maxBytes;
    while (this.current && !this.closed) {
      const size = Number((await this.current.handle.stat()).size);
      if (size < this.offset) {
        sink.onTruncate?.(this.offset, size);
        this.restart();
      }
      budget -= await this.drain(this.current.handle, size, budget, sink);
      if (this.offset < size) return budget <= 0;
      const next = await this.replacement(sink);
      if (!next) return false;
      // The writer may have added to the old file while we looked: finish it before moving on.
      if (Number((await this.current.handle.stat()).size) > this.offset) {
        await next.handle.close();
        if (budget <= 0) return true;
        continue;
      }
      this.lines.flush((line) => this.deliver(sink, line));
      await this.release();
      this.current = next;
      this.restart();
    }
    return false;
  }

  /** Reads up to `size`, at most `budget` bytes. Returns how many bytes it took. */
  private async drain(
    handle: FileHandle,
    size: number,
    budget: number,
    sink: FollowSink,
  ): Promise<number> {
    let taken = 0;
    while (this.offset < size && taken < budget && !this.closed) {
      const chunk = Buffer.alloc(Math.min(CHUNK_BYTES, size - this.offset, budget - taken));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, this.offset);
      if (bytesRead === 0) break;
      this.lines.push(this.decoder.write(chunk.subarray(0, bytesRead)), (line) =>
        this.deliver(sink, line),
      );
      // Moved only after the piece was handled.
      this.offset += bytesRead;
      taken += bytesRead;
    }
    this.lastError = null;
    return taken;
  }

  private async openFirst(sink: FollowSink): Promise<boolean> {
    try {
      this.current = await this.openPath();
    } catch (error) {
      // Not there (or not a file): whatever appears later is new and is read from its first line.
      // Not readable yet: it is the same old file, so it still starts at its end.
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT' || code === 'EISDIR') this.looked = true;
      this.report(sink, error);
      return false;
    }
    const size = Number((await this.current.handle.stat()).size);
    this.restart();
    if (!this.looked && this.fromEnd) this.offset = size;
    this.looked = true;
    return true;
  }

  private async openPath(): Promise<OpenFile> {
    // Checked first: opening a pipe would hang, and Docker makes a directory for a missing mount source.
    if (!(await stat(this.filePath)).isFile()) {
      throw Object.assign(new Error(`not a regular file: ${this.filePath}`), { code: 'EISDIR' });
    }
    const handle = await open(this.filePath, 'r');
    const info = await handle.stat({ bigint: true });
    return { handle, device: info.dev, inode: info.ino };
  }

  /**
   * The new file at the path after a rename-style rotation, once it has something in it. Until then the
   * writer may still be using the old one (nginx writes there until `nginx -s reopen`).
   */
  private async replacement(sink: FollowSink): Promise<OpenFile | null> {
    try {
      const info = await stat(this.filePath, { bigint: true });
      const same = info.dev === this.current?.device && info.ino === this.current.inode;
      if (same || info.size === 0n) return null;
      return await this.openPath();
    } catch (error) {
      // Renamed away and not recreated yet: keep reading the old file and look again next time.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.report(sink, error);
      return null;
    }
  }

  private deliver(sink: FollowSink, line: string): void {
    try {
      sink.onLine(line);
    } catch (error) {
      // One line that breaks a detector must not lose the lines after it.
      sink.onError?.(error);
    }
  }

  private report(sink: FollowSink, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    if (message === this.lastError) return;
    this.lastError = message;
    sink.onError?.(error);
  }

  private restart(): void {
    this.offset = 0;
    this.lines.reset();
    this.decoder = new StringDecoder('utf8');
  }

  private async release(): Promise<void> {
    const file = this.current;
    this.current = null;
    await file?.handle.close().catch(() => {
      // Nothing to do: the descriptor is gone either way.
    });
  }
}

/**
 * Follows one path like `tail -F`: survives truncation, rename-style rotation and a file that does not
 * exist yet. With `fromEnd`, a file that exists on the first read is read from its end.
 */
export function createFileFollower(filePath: string, fromEnd = true): FileFollower {
  return new Follower(filePath, fromEnd);
}
