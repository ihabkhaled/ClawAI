import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../app/config/app.config';
import {
  ANTIVIRUS_STREAM_INFECTED_REASON,
  ANTIVIRUS_UNAVAILABLE_REASON,
  ANTIVIRUS_UNEXPECTED_REASON_PREFIX,
  CLAMAV_FAIL_FAST_WINDOW_MS,
  CLAMAV_HEALTH_GRACE_MS,
  CLAMAV_PING_TIMEOUT_MS,
  CLAMAV_PONG_REPLY,
  CLAMAV_SCAN_DEADLINE_MS,
  CLAMAV_SCAN_SOCKET_TIMEOUT_MS,
  CLAMAV_STREAM_CALLER_ERROR_CODES,
  CLAMAV_STREAM_CONNECT_TIMEOUT_MS,
  CLAMAV_STREAM_FRAME_BYTES,
  CLAMAV_STREAM_IDLE_TIMEOUT_MS,
  CLAMAV_STREAM_NEVER_CONNECTED_ERROR_CODES,
  CLAMAV_STREAM_RECONNECT_DELAY_MS,
  CLAMAV_STREAM_RECONNECT_GRACE_MS,
  CLAMAV_STREAM_SHORT_ERROR_CODE,
  CLAMAV_STREAM_TOO_LARGE_ERROR_CODE,
} from '../../common/constants/clamav.constants';
import { ClamScanOutcome } from '../../common/enums/clam-scan-outcome.enum';
import {
  clamErrorCode,
  computeClamBackoffMs,
  isNeverConnected,
  isTransientClamError,
  sendInstream,
  sendInstreamStream,
  sendPing,
} from '../../common/utilities/clamav-scanner.utility';
import { ClamavSocketError } from '../../common/errors/clamav-socket.error';
import type { ClamStreamScanOptions } from '../../common/types/clamav-stream.types';
import type { ClamScanResult } from '../../modules/files/types/file-security.types';

/**
 * The one clamd client (ClamAV, port 3310).
 *
 * `scan` rides out a clamd restart: transient connection errors are retried
 * with bounded exponential backoff until CLAMAV_SCAN_DEADLINE_MS, then the
 * scan FAILS CLOSED as UNAVAILABLE — an unscanned file is never clean.
 * `ping` is the health probe (`zPING` → `PONG`), and never throws.
 *
 * Logs carry the socket error CODE only: Node's message embeds the container
 * IP (`connect ECONNREFUSED 172.18.0.6:3310`).
 */
@Injectable()
export class ClamavClient {
  private readonly logger = new Logger(ClamavClient.name);
  /** Until when a scan tries once instead of waiting a whole deadline again. */
  private failFastUntilMs = 0;
  /** When clamd last answered PONG, for the health grace. 0 = never (a fresh process reports it plainly). */
  private lastPongAtMs = 0;

  async scan(buffer: Buffer): Promise<ClamScanResult> {
    const config = AppConfig.get();
    if (!config.CLAMAV_ENABLED) {
      this.logger.debug('scan: ClamAV disabled — skipping scan');
      return { clean: true, outcome: ClamScanOutcome.DISABLED, reason: 'scan_disabled' };
    }

    const startedAt = Date.now();
    const failFast = startedAt < this.failFastUntilMs;
    let attempt = 0;
    let lastCode = 'UNKNOWN';
    let isNeverReached = true;

    for (;;) {
      attempt += 1;
      try {
        const reply = await sendInstream(
          config.CLAMAV_HOST,
          config.CLAMAV_PORT,
          buffer,
          CLAMAV_SCAN_SOCKET_TIMEOUT_MS,
        );
        this.failFastUntilMs = 0;
        if (attempt > 1) {
          this.logger.log(
            `scan: clamd answered after ${String(attempt)} attempts (${String(Date.now() - startedAt)} ms)`,
          );
        }
        return this.interpret(reply);
      } catch (error: unknown) {
        lastCode = clamErrorCode(error);
        isNeverReached &&= isNeverConnected(error);
        const elapsed = Date.now() - startedAt;
        const remaining = CLAMAV_SCAN_DEADLINE_MS - elapsed;
        if (failFast || !isTransientClamError(error) || remaining <= 0) {
          break;
        }
        const delay = Math.min(computeClamBackoffMs(attempt), remaining);
        this.logger.warn(
          `scan: clamd unreachable (${lastCode}), attempt ${String(attempt)}, retrying in ${String(delay)} ms (${String(elapsed)}/${String(CLAMAV_SCAN_DEADLINE_MS)} ms)`,
        );
        await this.sleep(delay);
      }
    }

    if (!failFast && isTransientClamError({ code: lastCode })) {
      this.failFastUntilMs = Date.now() + CLAMAV_FAIL_FAST_WINDOW_MS;
    }
    this.logger.error(
      `scan: FAIL CLOSED — clamd unreachable (${lastCode}) after ${String(attempt)} attempts in ${String(Date.now() - startedAt)} ms${failFast ? ' (fail-fast window)' : ''}`,
    );
    return {
      clean: false,
      outcome: ClamScanOutcome.UNAVAILABLE,
      reason: ANTIVIRUS_UNAVAILABLE_REASON,
      ...(isNeverReached ? { neverReached: true } : {}),
    };
  }

  /**
   * Scans a body that is still arriving, piped to clamd as it comes (ADR-262 addendum). Constant memory.
   * NO retry and no fail-fast window: a stream cannot be replayed, so clamd giving no verdict (down, loading,
   * silent, closed mid-stream, past `signal`'s deadline) is `UNAVAILABLE` at once and the caller sends the file
   * again. The verdict's wording (a signature name, an error line) never reaches the result or a log. A body
   * longer or shorter than `expectedBytes`, or a sender that left, is the caller's error and is rethrown.
   */
  async scanStream(
    chunks: AsyncIterable<Buffer>,
    options: ClamStreamScanOptions,
  ): Promise<ClamScanResult> {
    const config = AppConfig.get();
    if (!config.CLAMAV_ENABLED) {
      this.logger.debug('scanStream: ClamAV disabled — skipping scan');
      await this.drainCounting(chunks, options.expectedBytes);
      return { clean: true, outcome: ClamScanOutcome.DISABLED, reason: 'scan_disabled' };
    }
    try {
      const reply = await this.streamWithReconnectGrace(config, chunks, options);
      return this.interpret(reply, true);
    } catch (error: unknown) {
      const code = clamErrorCode(error);
      if (CLAMAV_STREAM_CALLER_ERROR_CODES.has(code)) {
        throw error;
      }
      this.logger.error(
        `scanStream: FAIL CLOSED — clamd gave no verdict (${code}); a stream cannot be replayed`,
      );
      return {
        clean: false,
        outcome: ClamScanOutcome.UNAVAILABLE,
        reason: ANTIVIRUS_UNAVAILABLE_REASON,
      };
    }
  }

  /**
   * A stream scan that rides out a clamd that is not accepting connections yet (the daily signature
   * reload, a restart). Only a connection that was NEVER made is tried again: `sendInstreamStream`
   * reads the body only after it connects, so no byte was consumed and none was sent, and the same
   * body can be offered again. Any other failure, and the end of the grace, is returned to the caller
   * unchanged, which fails closed (`UNAVAILABLE`) exactly as before.
   */
  private async streamWithReconnectGrace(
    config: ReturnType<typeof AppConfig.get>,
    chunks: AsyncIterable<Buffer>,
    options: ClamStreamScanOptions,
  ): Promise<string> {
    const startedAt = Date.now();
    for (;;) {
      try {
        return await sendInstreamStream(config.CLAMAV_HOST, config.CLAMAV_PORT, chunks, {
          signal: options.signal,
          expectedBytes: options.expectedBytes,
          connectMs: CLAMAV_STREAM_CONNECT_TIMEOUT_MS,
          idleMs: CLAMAV_STREAM_IDLE_TIMEOUT_MS,
          frameBytes: CLAMAV_STREAM_FRAME_BYTES,
        });
      } catch (error: unknown) {
        const code = clamErrorCode(error);
        const elapsed = Date.now() - startedAt;
        if (
          !CLAMAV_STREAM_NEVER_CONNECTED_ERROR_CODES.has(code) ||
          options.signal.aborted ||
          elapsed + CLAMAV_STREAM_RECONNECT_DELAY_MS > CLAMAV_STREAM_RECONNECT_GRACE_MS
        ) {
          throw error;
        }
        this.logger.warn(
          `scanStream: clamd not accepting connections (${code}), trying again in ${String(CLAMAV_STREAM_RECONNECT_DELAY_MS)} ms`,
        );
        await this.sleep(CLAMAV_STREAM_RECONNECT_DELAY_MS);
      }
    }
  }

  /**
   * clamd readiness: true on PONG, false when it does not answer in CLAMAV_PING_TIMEOUT_MS, null when
   * ClamAV is disabled (not measured). A failed PING within CLAMAV_HEALTH_GRACE_MS of the last PONG is
   * still reported up: the daily signature reload refuses connections for a few seconds and must not
   * turn the status page or an alert red. This is a READING only; no scan consults it, so a clamd that
   * is really gone still fails every upload closed.
   */
  async ping(): Promise<boolean | null> {
    const config = AppConfig.get();
    if (!config.CLAMAV_ENABLED) {
      return null;
    }
    let answered = false;
    try {
      const reply = await sendPing(config.CLAMAV_HOST, config.CLAMAV_PORT, CLAMAV_PING_TIMEOUT_MS);
      answered = reply === CLAMAV_PONG_REPLY;
    } catch (error: unknown) {
      this.logger.debug(`ping: clamd unreachable (${clamErrorCode(error)})`);
    }
    const now = Date.now();
    if (answered) {
      this.lastPongAtMs = now;
      return true;
    }
    return this.lastPongAtMs > 0 && now - this.lastPongAtMs < CLAMAV_HEALTH_GRACE_MS;
  }

  /** `redact`: the stream route keeps neither a signature name nor the scanner's words, in the result or a log. */
  private interpret(reply: string, redact = false): ClamScanResult {
    if (reply.endsWith('OK')) {
      this.logger.debug('scan: file is clean');
      return { clean: true, outcome: ClamScanOutcome.CLEAN, reason: 'clean' };
    }
    if (reply.endsWith('FOUND')) {
      const threat = reply.replace('stream: ', '').replace(' FOUND', '').trim();
      this.logger.warn(
        redact ? 'scan: THREAT DETECTED in a stream' : `scan: THREAT DETECTED — ${threat}`,
      );
      return {
        clean: false,
        outcome: ClamScanOutcome.INFECTED,
        reason: redact ? ANTIVIRUS_STREAM_INFECTED_REASON : threat,
      };
    }
    this.logger.warn(
      redact
        ? 'scan: unexpected clamd reply to a stream'
        : `scan: unexpected clamd reply — ${reply}`,
    );
    return {
      clean: false,
      outcome: ClamScanOutcome.UNEXPECTED,
      reason: redact ? ANTIVIRUS_UNEXPECTED_REASON_PREFIX : `unexpected_response: ${reply}`,
    };
  }

  /** ClamAV switched off (development only): the body is still read and its size still checked. */
  private async drainCounting(chunks: AsyncIterable<Buffer>, expectedBytes: number): Promise<void> {
    let seen = 0;
    for await (const chunk of chunks) {
      seen += chunk.length;
      if (seen > expectedBytes) {
        throw new ClamavSocketError(
          CLAMAV_STREAM_TOO_LARGE_ERROR_CODE,
          'the body is longer than it declared',
        );
      }
    }
    if (seen !== expectedBytes) {
      throw new ClamavSocketError(
        CLAMAV_STREAM_SHORT_ERROR_CODE,
        'the body is shorter than it declared',
      );
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }
}
