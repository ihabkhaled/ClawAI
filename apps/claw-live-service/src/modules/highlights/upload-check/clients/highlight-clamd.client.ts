import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { connect, type Socket } from 'node:net';

import { Inject, Injectable, Optional } from '@nestjs/common';

import type { HighlightScanWindow } from '../../contracts/types/highlight-scan-window.types';

import {
  HIGHLIGHT_CLAMD_CONNECT_TIMEOUT_MS,
  HIGHLIGHT_CLAMD_END_OF_STREAM,
  HIGHLIGHT_CLAMD_FRAME_BYTES,
  HIGHLIGHT_CLAMD_HOST,
  HIGHLIGHT_CLAMD_IDLE_TIMEOUT_MS,
  HIGHLIGHT_CLAMD_INSTREAM_COMMAND,
  HIGHLIGHT_CLAMD_PORT,
  HIGHLIGHT_CLAMD_REPLY_MAX_BYTES,
  HIGHLIGHT_CLAMD_SEND_TIMEOUT_MS,
  HIGHLIGHT_CLAMD_VERSION_COMMAND,
  HIGHLIGHT_CLAMD_VERSION_TIMEOUT_MS,
  HIGHLIGHT_UPLOAD_NO_LINKS,
  HighlightClamdFailure,
} from '../constants/highlight-upload-check.constants';
import { HIGHLIGHT_CLAMD_ENDPOINT } from '../constants/highlight-upload-check.tokens';
import { HighlightClamdReply } from '../enums/highlight-clamd-reply.enum';
import { HighlightClamdError } from '../errors/highlight-clamd.error';
import type {
  HighlightClamdEndpoint,
  HighlightClamdVerdict,
} from '../types/highlight-upload-check.types';
import { parseHighlightClamdReply } from '../utilities/highlight-clamd-reply.utility';
import { highlightClamdVerdictWaitMs } from '../utilities/highlight-clamd-wait.utility';

/**
 * A plain TCP client of clamd's INSTREAM protocol (ADR-259): one socket, one `zINSTREAM` command, the file as
 * length-prefixed frames, a zero frame, one line back. No `clamscan` binary, no shell, no child process: the only
 * thing it opens is a socket to the scanner container and the file, read-only and never through a link.
 *
 * With a `window` only that byte range is sent (ADR-272: a file above clamd's limit is scanned in overlapping
 * windows, one stream each); the returned hash is then the window's own.
 *
 * The file is streamed once. The same pass computes its sha256, which is only kept with a clean verdict. A file
 * whose size is not the expected one, or above the cap, is refused before a byte is sent; a file that grows while
 * it is read stops the scan. Every wait is bounded: connect; while sending, idle and the whole send; after the last
 * byte, a verdict wait scaled to the size (clamd is silent while it scans). A scanner that cannot be reached,
 * does not answer in time or answers anything but the two known lines gives NO verdict: the caller treats that as
 * "unavailable" and never as clean.
 */
@Injectable()
export class HighlightClamdClient {
  private readonly endpoint: HighlightClamdEndpoint;

  constructor(@Optional() @Inject(HIGHLIGHT_CLAMD_ENDPOINT) endpoint?: HighlightClamdEndpoint) {
    this.endpoint = endpoint ?? { host: HIGHLIGHT_CLAMD_HOST, port: HIGHLIGHT_CLAMD_PORT };
  }

  /** Throws HighlightClamdError (a category only) or the abort reason of `signal`. */
  async scanFile(
    path: string,
    expectedBytes: bigint,
    maxBytes: bigint,
    signal: AbortSignal,
    window?: HighlightScanWindow,
  ): Promise<HighlightClamdVerdict> {
    signal.throwIfAborted();
    if (expectedBytes > maxBytes) throw new HighlightClamdError(HighlightClamdFailure.OVERSIZE);
    const handle = await open(path, constants.O_RDONLY | HIGHLIGHT_UPLOAD_NO_LINKS).catch(() => {
      throw new HighlightClamdError(HighlightClamdFailure.FILE);
    });
    let socket: Socket | undefined;
    try {
      const stats = await handle.stat();
      if (!stats.isFile() || BigInt(stats.size) !== expectedBytes) {
        throw new HighlightClamdError(HighlightClamdFailure.FILE);
      }
      signal.throwIfAborted();
      socket = await this.open(signal);
      return await this.stream(handle, socket, expectedBytes, signal, window);
    } catch (error: unknown) {
      if (signal.aborted) throw signal.reason ?? error;
      throw error instanceof HighlightClamdError
        ? error
        : new HighlightClamdError(HighlightClamdFailure.UNREACHABLE);
    } finally {
      socket?.destroy();
      await handle.close().catch(() => null);
    }
  }

  /** clamd's own `zVERSION` line (program, daily database and its build time). Throws HighlightClamdError. */
  async version(): Promise<string> {
    const socket = await this.open(new AbortController().signal);
    let failure: HighlightClamdFailure | undefined;
    const stop = (reason: HighlightClamdFailure): void => {
      failure ??= reason;
      socket.destroy();
    };
    const deadline = setTimeout(
      () => stop(HighlightClamdFailure.TIMEOUT),
      this.endpoint.idleTimeoutMs ?? HIGHLIGHT_CLAMD_VERSION_TIMEOUT_MS,
    );
    try {
      const reply = this.readReply(socket, stop);
      reply.catch(() => null);
      await this.write(socket, Buffer.from(HIGHLIGHT_CLAMD_VERSION_COMMAND, 'latin1'));
      const text = await reply;
      if (failure !== undefined) throw new HighlightClamdError(failure);
      return text;
    } catch (error: unknown) {
      throw error instanceof HighlightClamdError
        ? error
        : new HighlightClamdError(failure ?? HighlightClamdFailure.UNREACHABLE);
    } finally {
      clearTimeout(deadline);
      socket.destroy();
    }
  }

  private open(signal: AbortSignal): Promise<Socket> {
    return new Promise<Socket>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const socket = connect({ host: this.endpoint.host, port: this.endpoint.port });
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new HighlightClamdError(HighlightClamdFailure.TIMEOUT));
      }, this.endpoint.connectTimeoutMs ?? HIGHLIGHT_CLAMD_CONNECT_TIMEOUT_MS);
      const onAbort = (): void => {
        socket.destroy();
        reject(signal.reason);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      socket.once('connect', () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        resolve(socket);
      });
      socket.once('error', () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        reject(new HighlightClamdError(HighlightClamdFailure.UNREACHABLE));
      });
    });
  }

  private async stream(
    handle: Awaited<ReturnType<typeof open>>,
    socket: Socket,
    expectedBytes: bigint,
    signal: AbortSignal,
    window?: HighlightScanWindow,
  ): Promise<HighlightClamdVerdict> {
    let failure: HighlightClamdFailure | undefined;
    const stop = (reason: HighlightClamdFailure): void => {
      failure ??= reason;
      socket.destroy();
    };
    socket.setTimeout(this.endpoint.idleTimeoutMs ?? HIGHLIGHT_CLAMD_IDLE_TIMEOUT_MS, () =>
      stop(HighlightClamdFailure.TIMEOUT),
    );
    let deadline = setTimeout(
      () => stop(HighlightClamdFailure.TIMEOUT),
      this.endpoint.sendTimeoutMs ?? HIGHLIGHT_CLAMD_SEND_TIMEOUT_MS,
    );
    const onAbort = (): void => {
      socket.destroy();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    // An abort that came before the listener existed fires no event: look now.
    if (signal.aborted) socket.destroy();
    const reply = this.readReply(socket, stop);
    reply.catch(() => null);
    const hash = createHash('sha256');
    try {
      await this.write(socket, Buffer.from(HIGHLIGHT_CLAMD_INSTREAM_COMMAND, 'latin1'));
      const frame = Buffer.allocUnsafe(4 + HIGHLIGHT_CLAMD_FRAME_BYTES);
      const wanted = window?.length ?? expectedBytes;
      let sent = 0n;
      for (;;) {
        const bytesRead = await this.readFrame(handle, frame, window, sent);
        if (bytesRead === 0) break;
        sent += BigInt(bytesRead);
        // A file that grows while it is read is not the file that was sized: stop.
        if (sent > wanted) throw new HighlightClamdError(HighlightClamdFailure.OVERSIZE);
        frame.writeUInt32BE(bytesRead, 0);
        hash.update(frame.subarray(4, 4 + bytesRead));
        await this.write(socket, frame.subarray(0, 4 + bytesRead));
      }
      if (sent !== wanted) throw new HighlightClamdError(HighlightClamdFailure.FILE);
      await this.write(socket, HIGHLIGHT_CLAMD_END_OF_STREAM);
      // Every byte is sent: clamd now scans and says nothing, so silence is not a fault. The idle timeout goes
      // off and the verdict gets its own bounded wait; running out of it is no verdict, never a pass.
      socket.setTimeout(0);
      clearTimeout(deadline);
      deadline = setTimeout(
        () => stop(HighlightClamdFailure.TIMEOUT),
        this.endpoint.verdictTimeoutMs ?? highlightClamdVerdictWaitMs(sent),
      );
      const verdict = parseHighlightClamdReply(await reply);
      if (verdict === HighlightClamdReply.CLEAN) {
        return { kind: 'CLEAN', sha256: hash.digest('hex'), bytes: sent };
      }
      if (verdict === HighlightClamdReply.INFECTED) return { kind: 'INFECTED' };
      // Over clamd's own limit: the file could not be fully scanned. Refused as a scan limit, never as infected.
      if (verdict === HighlightClamdReply.LIMIT_EXCEEDED) {
        throw new HighlightClamdError(HighlightClamdFailure.SCAN_LIMIT);
      }
      throw new HighlightClamdError(HighlightClamdFailure.PROTOCOL);
    } catch (error: unknown) {
      if (error instanceof HighlightClamdError && error.failure === HighlightClamdFailure.FILE) {
        throw error;
      }
      if (failure !== undefined) throw new HighlightClamdError(failure);
      if (error instanceof HighlightClamdError) throw error;
      // The scanner closed the socket while it was written to: what it said, if anything, decides.
      throw new HighlightClamdError(
        (await this.lastWords(reply)) === ''
          ? HighlightClamdFailure.UNREACHABLE
          : HighlightClamdFailure.PROTOCOL,
      );
    } finally {
      clearTimeout(deadline);
      signal.removeEventListener('abort', onAbort);
    }
  }

  /** The next frame after its 4-byte length: from the window's range, else from where the file is read to. */
  private async readFrame(
    handle: Awaited<ReturnType<typeof open>>,
    frame: Buffer,
    window: HighlightScanWindow | undefined,
    sent: bigint,
  ): Promise<number> {
    if (window === undefined) {
      return (await handle.read(frame, 4, HIGHLIGHT_CLAMD_FRAME_BYTES, null)).bytesRead;
    }
    const left = Number(window.length - sent);
    if (left <= 0) return 0;
    const length = Math.min(left, HIGHLIGHT_CLAMD_FRAME_BYTES);
    return (await handle.read(frame, 4, length, Number(window.offset + sent))).bytesRead;
  }

  private write(socket: Socket, data: Buffer): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      socket.write(data, (error) => {
        if (error === null || error === undefined) resolve();
        else reject(error);
      });
    });
  }

  /** The scanner's whole answer: capped, and ended by the scanner closing its side. */
  private readReply(
    socket: Socket,
    stop: (reason: HighlightClamdFailure) => void,
  ): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const parts: Buffer[] = [];
      let length = 0;
      socket.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > HIGHLIGHT_CLAMD_REPLY_MAX_BYTES) {
          stop(HighlightClamdFailure.PROTOCOL);
          return;
        }
        parts.push(chunk);
        // clamd ends its reply with a NUL (the `z` commands): that is the whole answer.
        if (chunk.includes(0)) resolve(Buffer.concat(parts).toString('latin1'));
      });
      socket.once('close', () => resolve(Buffer.concat(parts).toString('latin1')));
      socket.once('error', () =>
        reject(new HighlightClamdError(HighlightClamdFailure.UNREACHABLE)),
      );
    });
  }

  private async lastWords(reply: Promise<string>): Promise<string> {
    return Promise.race([
      reply.then((text) => text.trim()).catch(() => ''),
      new Promise<string>((resolve) => {
        setTimeout(() => resolve(''), 1_000).unref();
      }),
    ]);
  }
}
