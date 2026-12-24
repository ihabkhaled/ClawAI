import { connect, type Socket } from 'node:net';
import {
  CLAMAV_EMPTY_REPLY_ERROR_CODE,
  CLAMAV_INSTREAM_COMMAND,
  CLAMAV_PING_COMMAND,
  CLAMAV_RETRY_BASE_DELAY_MS,
  CLAMAV_RETRY_MAX_DELAY_MS,
  CLAMAV_STREAM_NEVER_CONNECTED_ERROR_CODES,
  CLAMAV_STREAM_SHORT_ERROR_CODE,
  CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE,
  CLAMAV_STREAM_TOO_LARGE_ERROR_CODE,
  CLAMAV_TIMEOUT_ERROR_CODE,
  CLAMAV_TRANSIENT_ERROR_CODES,
} from '../constants/clamav.constants';
import { ClamavSocketError } from '../errors/clamav-socket.error';
import type { InstreamStreamOptions } from '../types/clamav-stream.types';

/**
 * The clamd wire protocol, and nothing else: open a socket, send one command,
 * return the reply. Retry, deadline and fail-closed policy live in
 * `ClamavClient` (src/infrastructure/clamav).
 */

/** Stream `buffer` to clamd with INSTREAM and return its verdict line. */
export function sendInstream(
  host: string,
  port: number,
  buffer: Buffer,
  timeoutMs: number,
): Promise<string> {
  return exchange(host, port, timeoutMs, (socket) => {
    socket.write(Buffer.from(CLAMAV_INSTREAM_COMMAND));
    const sizeBuffer = Buffer.alloc(4);
    sizeBuffer.writeUInt32BE(buffer.length, 0);
    socket.write(sizeBuffer);
    socket.write(buffer);
    socket.write(Buffer.alloc(4, 0));
  });
}

/**
 * INSTREAM for a body that is still arriving (ADR-262 addendum): each piece is framed and written as it comes, with
 * backpressure, so memory holds a few pieces and never the file. A stream cannot be replayed, so any failure ends
 * the exchange and the caller sends the file again.
 *
 * Bounded three ways: `signal` (the whole deadline, or the sender leaving: its `reason` is the error), a connect
 * timeout then an idle timeout while the body is being written (no byte moving either way), and the declared
 * size (`expectedBytes`: more or fewer ends it with a caller error, the terminator is not sent for a short body).
 * After the terminator only `signal` bounds the wait for the verdict: clamd scans the spooled body then, which
 * takes minutes for a big file. A reply that arrives before the end (clamd's size limit) is the verdict.
 */
export function sendInstreamStream(
  host: string,
  port: number,
  chunks: AsyncIterable<Buffer>,
  options: InstreamStreamOptions,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reply: Buffer[] = [];
    const drainWaiters: Array<() => void> = [];
    let settled = false;
    let idleTimer: NodeJS.Timeout | undefined;
    let sent = 0;

    const finish = (error: Error | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(idleTimer);
      options.signal.removeEventListener('abort', onAbort);
      socket.destroy();
      for (const waiter of drainWaiters.splice(0)) {
        waiter();
      }
      if (error !== null) {
        reject(error);
        return;
      }
      const text = Buffer.concat(reply).toString('utf-8').replaceAll('\0', '').trim();
      if (text.length === 0) {
        reject(
          new ClamavSocketError(CLAMAV_EMPTY_REPLY_ERROR_CODE, 'clamd closed without a reply'),
        );
        return;
      }
      resolve(text);
    };
    const onAbort = (): void => finish(streamAbortError(options.signal));
    const armIdle = (ms: number): void => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        finish(new ClamavSocketError(CLAMAV_TIMEOUT_ERROR_CODE, 'clamd stream stalled'));
      }, ms);
    };
    const drained = (): Promise<void> =>
      new Promise((done) => {
        drainWaiters.push(done);
        socket.once('drain', done);
      });

    const pump = async (): Promise<void> => {
      socket.write(Buffer.from(CLAMAV_INSTREAM_COMMAND));
      try {
        for await (const chunk of chunks) {
          if (settled) {
            return;
          }
          sent += chunk.length;
          if (sent > options.expectedBytes) {
            throw new ClamavSocketError(
              CLAMAV_STREAM_TOO_LARGE_ERROR_CODE,
              'the body is longer than it declared',
            );
          }
          armIdle(options.idleMs);
          for (let at = 0; at < chunk.length; at += options.frameBytes) {
            const frame = chunk.subarray(at, at + options.frameBytes);
            const size = Buffer.allocUnsafe(4);
            size.writeUInt32BE(frame.length, 0);
            socket.write(size);
            if (!socket.write(frame)) {
              await drained();
            }
            if (settled) {
              return;
            }
          }
        }
      } catch (error: unknown) {
        // Only the body's own iteration throws here: a socket failure arrives as an event.
        throw error instanceof ClamavSocketError
          ? error
          : new ClamavSocketError(CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE, 'the sender left');
      }
      if (settled) {
        return;
      }
      if (sent !== options.expectedBytes) {
        throw new ClamavSocketError(
          CLAMAV_STREAM_SHORT_ERROR_CODE,
          'the body is shorter than it declared',
        );
      }
      clearTimeout(idleTimer);
      socket.write(Buffer.alloc(4, 0));
    };

    if (options.signal.aborted) {
      reject(streamAbortError(options.signal));
      return;
    }
    options.signal.addEventListener('abort', onAbort, { once: true });
    const socket: Socket = connect(port, host, () => {
      armIdle(options.idleMs);
      pump().catch((error: unknown) => finish(error instanceof Error ? error : null));
    });
    armIdle(options.connectMs);
    socket.on('data', (data: Buffer) => {
      reply.push(data);
      // clamd's reply to a z-command ends with a NUL: that is the verdict, even when it comes before the end
      // of the body (its size limit) and clamd then resets the connection under the writes still in flight.
      if (data.includes(0)) {
        finish(null);
      }
    });
    socket.on('end', () => finish(null));
    socket.on('close', () => finish(null));
    socket.on('error', (err: Error) => finish(reply.length > 0 ? null : err));
  });
}

/** The error an aborted stream exchange reports: the signal's own reason, or "the sender left". */
export function streamAbortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new ClamavSocketError(CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE, 'the sender left');
}

/** Send `zPING` and return the reply (`PONG` when clamd is ready). */
export function sendPing(host: string, port: number, timeoutMs: number): Promise<string> {
  return exchange(host, port, timeoutMs, (socket) => {
    socket.write(Buffer.from(CLAMAV_PING_COMMAND));
  });
}

/**
 * True when the error means "clamd is not answering right now" — refused,
 * reset, timed out, closed with no reply — rather than a verdict on the file.
 */
export function isTransientClamError(error: unknown): boolean {
  return (
    CLAMAV_TRANSIENT_ERROR_CODES.has(clamErrorCode(error)) ||
    clamErrorCode(error) === CLAMAV_EMPTY_REPLY_ERROR_CODE
  );
}

/**
 * True only when the connection was never made, so clamd got no byte of the file. A read or a write that fails with one
 * of the same codes (a host that went away) happened on a connection that was.
 */
export function isNeverConnected(error: unknown): boolean {
  const syscall: unknown = Reflect.get(Object(error), 'syscall');
  return (
    CLAMAV_STREAM_NEVER_CONNECTED_ERROR_CODES.has(clamErrorCode(error)) &&
    syscall !== 'read' &&
    syscall !== 'write'
  );
}

/**
 * The error's stable code (`ECONNREFUSED`, …) or `UNKNOWN`. Logs use this, not
 * `error.message`: Node's message embeds the resolved container IP.
 */
export function clamErrorCode(error: unknown): string {
  if (error !== null && typeof error === 'object' && 'code' in error) {
    const { code } = error;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
  }
  return 'UNKNOWN';
}

/** Backoff before retry `attempt` (1-based): base × 2^(attempt-1), capped. */
export function computeClamBackoffMs(attempt: number): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(CLAMAV_RETRY_MAX_DELAY_MS, CLAMAV_RETRY_BASE_DELAY_MS * 2 ** exponent);
}

function exchange(
  host: string,
  port: number,
  timeoutMs: number,
  send: (socket: Socket) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (error: Error | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      if (error !== null) {
        reject(error);
        return;
      }
      const reply = Buffer.concat(chunks).toString('utf-8').replaceAll('\0', '').trim();
      if (reply.length === 0) {
        // clamd accepted the connection but closed it before replying — seen
        // while it is still loading its database. Transient, not a verdict.
        reject(
          new ClamavSocketError(CLAMAV_EMPTY_REPLY_ERROR_CODE, 'clamd closed without a reply'),
        );
        return;
      }
      resolve(reply);
    };

    const socket: Socket = connect(port, host, () => send(socket));
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('end', () => finish(null));
    socket.on('close', () => finish(null));
    socket.on('error', (err: Error) => finish(err));
    socket.setTimeout(timeoutMs, () => {
      finish(new ClamavSocketError(CLAMAV_TIMEOUT_ERROR_CODE, 'clamd did not answer in time'));
    });
  });
}
