import { HighlightUploadStatus, type HighlightUploadView } from '@claw/shared-types';

import {
  HIGHLIGHT_UPLOAD_CHUNK_RETRIES,
  HIGHLIGHT_UPLOAD_OFFLINE_WAIT_MS,
  HIGHLIGHT_UPLOAD_POLL_MS,
} from '@/constants/highlight-upload.constants';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import type { HighlightUploadTransfer } from '@/types/highlight-upload.types';
import {
  computeBackoffMs,
  computeChunkRange,
  computeUploadProgress,
  sleep,
  throwIfUploadAborted,
} from '@/utilities/chunked-upload.utility';
import { highlightErrorCodeOf } from '@/utilities/highlight-format.utility';
import { highlightUploadPollMax } from '@/utilities/highlight-upload.utility';

/** The network work of an upload: parts, the check's poll and the wait for a connection. */
export const highlightUploadTransfer = {
  /** One part, tried again (bounded, with backoff) unless the server refused it. */
  async sendPart(
    transfer: HighlightUploadTransfer,
    index: number,
    bytes: Blob,
  ): Promise<HighlightUploadView> {
    const { uploadId, signal } = transfer;
    let last: unknown;
    for (let attempt = 1; attempt <= HIGHLIGHT_UPLOAD_CHUNK_RETRIES; attempt += 1) {
      throwIfUploadAborted(signal);
      try {
        return await highlightRepository.sendUploadChunk(uploadId, index, bytes, signal);
      } catch (failure) {
        last = failure;
        throwIfUploadAborted(signal);
        // A refusal by the server (wrong part, closed upload) will not change by asking again.
        if (highlightErrorCodeOf(failure) !== null) {
          throw failure;
        }
        if (attempt < HIGHLIGHT_UPLOAD_CHUNK_RETRIES) {
          await sleep(computeBackoffMs(attempt));
        }
      }
    }
    throw last;
  },

  /**
   * Every part the server does not hold, in order. Driven by the answers, not by a timer, so a
   * background tab keeps sending. Speed counts only the bytes sent in this run.
   */
  async sendMissing(transfer: HighlightUploadTransfer): Promise<void> {
    const { file, view, signal, onProgress } = transfer;
    const held = new Set(view.receivedChunks);
    const startedAt = Date.now();
    let done = view.receivedChunks.reduce((total, index) => {
      const { start, end } = computeChunkRange(index, file.size, view.chunkBytes);
      return total + (end - start);
    }, 0);
    let sentNow = 0;
    const report = (expiresAt: string): void => {
      const elapsedMs = Date.now() - startedAt;
      const snapshot = computeUploadProgress({
        bytesUploaded: done,
        totalBytes: file.size,
        elapsedMs,
      });
      const bytesPerSecond = elapsedMs > 0 ? (sentNow * 1000) / elapsedMs : 0;
      const etaSeconds = bytesPerSecond > 0 ? (file.size - done) / bytesPerSecond : null;
      onProgress({ ...snapshot, bytesPerSecond, etaSeconds }, expiresAt);
    };
    // The bar is drawn only once there is a snapshot: show it while the first part is on its way.
    report(view.expiresAt);
    for (let index = 0; index < view.totalChunks; index += 1) {
      if (held.has(index)) {
        continue;
      }
      const { start, end } = computeChunkRange(index, file.size, view.chunkBytes);
      const answer = await highlightUploadTransfer.sendPart(
        transfer,
        index,
        file.slice(start, end),
      );
      throwIfUploadAborted(signal);
      done += end - start;
      sentNow += end - start;
      report(answer.expiresAt);
    }
  },

  /**
   * Waits while the server checks the file. Bounded by a count of polls; a background tab's slowed
   * timers only space them out, and returning to the tab asks at once.
   */
  async waitForCheck(
    uploadId: string,
    sizeBytes: number,
    signal: AbortSignal,
  ): Promise<HighlightUploadView> {
    const pollMax = highlightUploadPollMax(sizeBytes);
    for (let poll = 0; poll < pollMax; poll += 1) {
      throwIfUploadAborted(signal);
      const view = await highlightRepository.getUpload(uploadId, signal);
      if (view.status !== HighlightUploadStatus.VALIDATING) {
        return view;
      }
      await highlightUploadTransfer.delay(HIGHLIGHT_UPLOAD_POLL_MS, 'visibilitychange', document);
    }
    throw new Error('The check took too long');
  },

  /** Resolves when the browser says it is online again, or after one bounded wait. */
  waitForConnection(): Promise<void> {
    return highlightUploadTransfer.delay(HIGHLIGHT_UPLOAD_OFFLINE_WAIT_MS, 'online', window);
  },

  /** A delay that an event can end early. */
  async delay(ms: number, event: string, target: EventTarget): Promise<void> {
    let wake: () => void = () => undefined;
    const woken = new Promise<void>((resolve) => {
      wake = resolve;
    });
    target.addEventListener(event, wake);
    try {
      await Promise.race([sleep(ms), woken]);
    } finally {
      target.removeEventListener(event, wake);
    }
  },
};
