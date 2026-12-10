import {
  HighlightErrorCode,
  HighlightUploadStatus,
  type HighlightUploadView,
} from '@claw/shared-types';

import { HIGHLIGHT_UPLOAD_SENDING_PHASES } from '@/constants/highlight-upload-state.constants';
import {
  HIGHLIGHT_UPLOAD_OFFLINE_BUDGET_MS,
  HIGHLIGHT_UPLOAD_OFFLINE_MAX_WAITS,
  HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS,
  HIGHLIGHT_UPLOAD_REFRESH_MIN_MS,
  HIGHLIGHT_UPLOAD_REFRESH_RETRIES,
} from '@/constants/highlight-upload.constants';
import { HighlightUploadPhase, HighlightUploadProblemKind } from '@/enums/highlight.enum';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { highlightUploadTransfer } from '@/services/highlights/highlight-upload-transfer';
import { useAuthStore } from '@/stores/auth.store';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type {
  HighlightFileHandle,
  HighlightUploadChoice,
  HighlightUploadProblem,
  HighlightUploadRecord,
  HighlightUploadState,
} from '@/types/highlight-upload.types';
import { isBlobReadable } from '@/utilities/blob-read.utility';
import { throwIfUploadAborted } from '@/utilities/chunked-upload.utility';
import {
  deleteHighlightFileHandle,
  loadHighlightFileHandle,
  readHighlightFileFromHandle,
  saveHighlightFileHandle,
} from '@/utilities/highlight-file-handle.utility';
import { highlightErrorCodeOf } from '@/utilities/highlight-format.utility';
import { runHighlightPreflight } from '@/utilities/highlight-preflight.utility';
import {
  acquireHighlightUploadLock,
  clearHighlightUploadRecord,
  isHighlightUploadHeldElsewhere,
  readHighlightUploadRecord,
  writeHighlightUploadRecord,
} from '@/utilities/highlight-upload-record.utility';
import {
  highlightUploadExtension,
  isHighlightUploadRefusal,
} from '@/utilities/highlight-upload.utility';

/**
 * The video upload, outside any component (ADR-254): it holds the File and the abort signal, and
 * writes what happens into `useHighlightUploadStore`. Leaving a page changes nothing; only the user
 * (stop, dispose), a job made from the file, or sign-out ends it. The file name stays in the browser:
 * it is never sent and never logged.
 */
class HighlightUploadManager {
  private file: File | null = null;
  private handle: HighlightFileHandle | null = null;
  private controller: AbortController | null = null;
  private refreshTimer: number | null = null;
  private releaseLock: (() => void) | null = null;
  private isRestoring = false;

  constructor() {
    // A session that ends (expired, another tab, another account) stops the sending here. The record
    // stays for the same user to continue; signing out on purpose removes it (auth.service).
    useAuthStore.subscribe((state, previous) => {
      const before = previous.user?.id ?? null;
      if (before !== null && before !== (state.user?.id ?? null)) {
        this.stopForSignOut();
      }
    });
    useHighlightUploadStore.subscribe((state, previous) => {
      if (state.phase !== previous.phase) {
        this.guardUnload(HIGHLIGHT_UPLOAD_SENDING_PHASES.has(state.phase));
      }
    });
  }

  /** Checks the file here first; nothing is sent or created for a file that would be refused. */
  async choose(
    file: File,
    choice: HighlightUploadChoice,
    handle: HighlightFileHandle | null = null,
  ): Promise<void> {
    if (useHighlightUploadStore.getState().phase === HighlightUploadPhase.NEEDS_FILE) {
      this.resumeWith(file, handle);
      return;
    }
    this.dispose();
    const { limits } = choice;
    this.file = file;
    this.handle = handle;
    this.patch({
      ownerUserId: choice.userId,
      fileName: file.name,
      fileBytes: file.size,
      maxSourceSeconds: limits.maxSeconds,
      maxUploadBytes: limits.maxBytes,
    });
    if (highlightUploadExtension(file.name) === null || file.size === 0) {
      this.fail({ kind: HighlightUploadProblemKind.WRONG_TYPE }, false);
      return;
    }
    if (limits.maxBytes !== null && file.size > limits.maxBytes) {
      const kind = HighlightUploadProblemKind.FILE_TOO_BIG;
      this.fail({ kind, value: file.size, limit: limits.maxBytes }, false);
      return;
    }
    const own = this.arm();
    this.patch({ phase: HighlightUploadPhase.PREFLIGHT });
    const result = await runHighlightPreflight(file, limits);
    if (own.signal.aborted) {
      return;
    }
    if (result.problem !== null) {
      this.fail(result.problem, false);
      return;
    }
    this.patch({ lengthUnchecked: result.lengthUnchecked });
    await this.run(own);
  }

  pause(): void {
    this.controller?.abort();
    this.patch({ phase: HighlightUploadPhase.PAUSED });
  }

  /** Sends what the server does not hold, whether after a pause or a failure. */
  resume(): void {
    if (this.file !== null) {
      void this.run(this.arm());
    }
  }

  /** After a reload: continue from the stored file handle (the browser asks for permission). */
  async continueWithHandle(): Promise<void> {
    this.patch({ isResumePrompt: false });
    const handle = this.handle;
    if (handle === null) {
      return;
    }
    let file: File | null;
    try {
      file = await readHighlightFileFromHandle(handle);
    } catch {
      // Moved or deleted: only picking it again can help.
      this.handle = null;
      this.patch({ hasHandle: false, problem: { kind: HighlightUploadProblemKind.FILE_GONE } });
      return;
    }
    if (file !== null) {
      this.resumeWith(file, handle);
    }
  }

  setResumePrompt(isOpen: boolean): void {
    this.patch({ isResumePrompt: isOpen });
  }

  /** Stops and removes the upload; the server drops its copy. */
  dispose(): void {
    const { uploadId } = useHighlightUploadStore.getState();
    this.release();
    if (uploadId !== null) {
      clearHighlightUploadRecord(uploadId);
      highlightRepository.cancelUpload(uploadId).catch(() => undefined);
    }
    useHighlightUploadStore.getState().clear();
  }

  /** A job was made from this checked file: it is the job's now and is never cancelled from here. */
  markUsed(probeToken: string): void {
    const { probe, uploadId } = useHighlightUploadStore.getState();
    if (probe?.probeToken !== probeToken) {
      return;
    }
    this.release();
    clearHighlightUploadRecord(uploadId ?? undefined);
    useHighlightUploadStore.getState().clear();
  }

  /** The session ended: nothing more is sent and nothing of it is shown. */
  stopForSignOut(): void {
    this.release();
    useHighlightUploadStore.getState().clear();
  }

  /** After a reload or a reopened browser: offers to continue the signed-in user's own upload. */
  async restore(userId: string): Promise<void> {
    const state = useHighlightUploadStore.getState();
    if (state.ownerUserId !== null && state.ownerUserId !== userId) {
      this.stopForSignOut();
    }
    const record = readHighlightUploadRecord();
    if (record === null || this.isRestoring || !this.isIdle()) {
      return;
    }
    if (record.ownerUserId !== userId) {
      clearHighlightUploadRecord();
      return;
    }
    this.isRestoring = true;
    try {
      // Another tab is sending it: that tab owns it.
      if (!(await isHighlightUploadHeldElsewhere())) {
        await this.restoreRecord(record);
      }
    } finally {
      this.isRestoring = false;
    }
  }

  private isIdle(): boolean {
    return useHighlightUploadStore.getState().phase === HighlightUploadPhase.IDLE;
  }

  private async restoreRecord(record: HighlightUploadRecord): Promise<void> {
    const found = await highlightRepository.getUpload(record.uploadId).then(
      (view) => ({ view, code: null }),
      (failure: unknown) => ({ view: null, code: highlightErrorCodeOf(failure) }),
    );
    const handle = await loadHighlightFileHandle(record.uploadId);
    // Something else started while the server was asked.
    if (!this.isIdle()) {
      return;
    }
    this.handle = handle;
    this.patch({
      ownerUserId: record.ownerUserId,
      uploadId: record.uploadId,
      fileName: record.name,
      fileBytes: record.sizeBytes,
      maxSourceSeconds: record.maxSourceSeconds,
      hasHandle: handle !== null,
    });
    const view = found.view;
    if (view === null && found.code === HighlightErrorCode.HIGHLIGHT_NOT_FOUND) {
      this.serverGone();
      return;
    }
    if (view === null || view.status === HighlightUploadStatus.UPLOADING) {
      this.offerToContinue(view);
      return;
    }
    if (view.status !== HighlightUploadStatus.VALIDATING) {
      this.settle(view);
      return;
    }
    const own = this.arm();
    this.patch({ phase: HighlightUploadPhase.CHECKING });
    try {
      this.settle(await highlightUploadTransfer.waitForCheck(view.id, view.sizeBytes, own.signal));
    } catch (failure) {
      await this.failedRun(failure, own);
    }
  }

  /** Null view: the server could not be asked now; the upload may well still be there. */
  private offerToContinue(view: HighlightUploadView | null): void {
    this.patch({
      phase: HighlightUploadPhase.NEEDS_FILE,
      isResumePrompt: true,
      expiresAt: view?.expiresAt ?? null,
      percent:
        view === null ? null : Math.floor((view.receivedChunks.length / view.totalChunks) * 100),
    });
  }

  /** Only the same file may continue an upload: size, extension, last change and name. */
  resumeWith(file: File, handle: HighlightFileHandle | null): void {
    const record = readHighlightUploadRecord();
    if (
      record === null ||
      record.uploadId !== useHighlightUploadStore.getState().uploadId ||
      record.sizeBytes !== file.size ||
      record.lastModified !== file.lastModified ||
      record.extension !== highlightUploadExtension(file.name) ||
      record.name !== file.name
    ) {
      this.patch({
        isResumePrompt: false,
        problem: { kind: HighlightUploadProblemKind.WRONG_FILE },
      });
      return;
    }
    this.file = file;
    this.handle = handle;
    this.patch({ isResumePrompt: false });
    if (handle !== null) {
      void saveHighlightFileHandle(record.uploadId, handle);
    }
    this.resume();
  }

  /** One attempt to bring the upload to READY, from whatever the server already holds. */
  private async run(own: AbortController): Promise<void> {
    const file = this.file;
    if (file === null || !(await this.holdLock())) {
      return;
    }
    if (own.signal.aborted) {
      // Disposed while the lock was being taken: do not keep other tabs out.
      if (this.file === null) {
        this.unlock();
      }
      return;
    }
    const deadline = Date.now() + HIGHLIGHT_UPLOAD_OFFLINE_BUDGET_MS;
    for (let wait = 0; wait <= HIGHLIGHT_UPLOAD_OFFLINE_MAX_WAITS; wait += 1) {
      try {
        await this.transfer(file, own.signal);
        return;
      } catch (failure) {
        const isOffline = highlightErrorCodeOf(failure) === null && navigator.onLine === false;
        if (own.signal.aborted || !isOffline || Date.now() >= deadline) {
          await this.failedRun(failure, own);
          return;
        }
        this.patch({ phase: HighlightUploadPhase.WAITING });
        await highlightUploadTransfer.waitForConnection();
        if (own.signal.aborted) {
          return;
        }
      }
    }
    this.fail({ kind: HighlightUploadProblemKind.SERVER_CODE, code: null }, true);
  }

  /** Two tabs never send at once: without the lock nothing is created or sent from this one. */
  private async holdLock(): Promise<boolean> {
    if (this.releaseLock !== null) {
      return true;
    }
    const release = await acquireHighlightUploadLock();
    if (release === null) {
      this.fail({ kind: HighlightUploadProblemKind.OTHER_TAB }, true);
      return false;
    }
    this.releaseLock = release;
    return true;
  }

  private unlock(): void {
    this.releaseLock?.();
    this.releaseLock = null;
  }

  private async transfer(file: File, signal: AbortSignal): Promise<void> {
    this.patch({ phase: HighlightUploadPhase.STARTING, problem: null, canRetry: false });
    let view = await this.openUpload(file, signal);
    throwIfUploadAborted(signal);
    if (view.status === HighlightUploadStatus.UPLOADING) {
      this.patch({ phase: HighlightUploadPhase.UPLOADING });
      await highlightUploadTransfer.sendMissing({
        uploadId: view.id,
        file,
        view,
        signal,
        onProgress: (progress, expiresAt) =>
          this.patch({ progress, expiresAt, percent: progress.percent }),
      });
      this.patch({ phase: HighlightUploadPhase.CHECKING });
      throwIfUploadAborted(signal);
      const { id } = view;
      view = await highlightUploadTransfer.persist(signal, () =>
        highlightRepository.completeUpload(id, signal),
      );
    }
    if (view.status === HighlightUploadStatus.VALIDATING) {
      this.patch({ phase: HighlightUploadPhase.CHECKING });
      view = await highlightUploadTransfer.waitForCheck(view.id, file.size, signal);
    }
    throwIfUploadAborted(signal);
    this.settle(view);
  }

  private async openUpload(file: File, signal: AbortSignal): Promise<HighlightUploadView> {
    const { uploadId, ownerUserId } = useHighlightUploadStore.getState();
    if (uploadId !== null) {
      return highlightUploadTransfer.persist(signal, () =>
        highlightRepository.getUpload(uploadId, signal),
      );
    }
    const extension = highlightUploadExtension(file.name) ?? 'mp4';
    // Not aborted mid-flight: a stop must know the id to drop it, or the empty upload would block
    // the next one until it expired.
    const created = await highlightRepository.createUpload({ sizeBytes: file.size, extension });
    if (signal.aborted) {
      highlightRepository.cancelUpload(created.id).catch(() => undefined);
    }
    throwIfUploadAborted(signal);
    this.patch({
      uploadId: created.id,
      maxSourceSeconds: created.maxSourceSeconds,
      maxUploadBytes: created.maxUploadBytes,
    });
    writeHighlightUploadRecord({
      uploadId: created.id,
      ownerUserId: ownerUserId ?? '',
      sizeBytes: file.size,
      extension,
      lastModified: file.lastModified,
      name: file.name,
      maxSourceSeconds: created.maxSourceSeconds,
    });
    if (this.handle !== null) {
      void saveHighlightFileHandle(created.id, this.handle);
    }
    return created;
  }

  /** What the server finally said about the upload. */
  private settle(view: HighlightUploadView): void {
    if (view.status === HighlightUploadStatus.READY && view.source !== null) {
      // The server has every byte: the file on this device is not needed any more.
      void deleteHighlightFileHandle(view.id);
      this.unlock();
      this.patch({
        phase: HighlightUploadPhase.READY,
        probe: view.source,
        problem: null,
        canRetry: false,
        hasHandle: false,
      });
      this.scheduleRefresh(HIGHLIGHT_UPLOAD_REFRESH_RETRIES);
      return;
    }
    if (view.status === HighlightUploadStatus.REJECTED) {
      this.drop({ kind: HighlightUploadProblemKind.SERVER_CODE, code: view.errorCode });
      return;
    }
    this.serverGone();
  }

  private async failedRun(failure: unknown, own: AbortController): Promise<void> {
    if (own.signal.aborted) {
      return;
    }
    const code = highlightErrorCodeOf(failure);
    if (this.file !== null && !(await isBlobReadable(this.file))) {
      this.fail({ kind: HighlightUploadProblemKind.FILE_GONE }, false);
      return;
    }
    if (code === HighlightErrorCode.HIGHLIGHT_NOT_FOUND || (await this.isClosedByServer(code))) {
      this.serverGone();
      return;
    }
    const problem = { kind: HighlightUploadProblemKind.SERVER_CODE, code };
    if (isHighlightUploadRefusal(code)) {
      this.drop(problem);
      return;
    }
    this.fail(problem, true);
  }

  /** "Not in that state" may mean the server's sweeper closed the upload. */
  private async isClosedByServer(code: string | null): Promise<boolean> {
    const { uploadId } = useHighlightUploadStore.getState();
    if (code !== HighlightErrorCode.HIGHLIGHT_INVALID_STATE || uploadId === null) {
      return false;
    }
    const view = await highlightRepository.getUpload(uploadId).catch(() => null);
    return (
      view?.status === HighlightUploadStatus.EXPIRED ||
      view?.status === HighlightUploadStatus.CANCELLED
    );
  }

  private serverGone(): void {
    this.drop({ kind: HighlightUploadProblemKind.SERVER_GONE });
  }

  /** The server has nothing left for this upload: forget its id so nothing asks about it again. */
  private drop(problem: HighlightUploadProblem): void {
    clearHighlightUploadRecord(useHighlightUploadStore.getState().uploadId ?? undefined);
    this.patch({ uploadId: null, probe: null, expiresAt: null, hasHandle: false });
    this.fail(problem, false);
  }

  private fail(problem: HighlightUploadProblem, canRetry: boolean): void {
    // With nothing to retry, another tab may upload again.
    if (!canRetry) {
      this.unlock();
    }
    this.patch({ phase: HighlightUploadPhase.FAILED, problem, canRetry, isResumePrompt: false });
  }

  // The source token lasts 10 minutes. While the checked file waits, a fresh one is asked for a minute
  // before the old one ends (each ask schedules the next only when it got one: never an endless loop).
  private scheduleRefresh(retries: number, delayMs?: number): void {
    this.stopRefresh();
    const { probe, uploadId } = useHighlightUploadStore.getState();
    if (probe === null || uploadId === null) {
      return;
    }
    const wait =
      delayMs ??
      Math.max(
        HIGHLIGHT_UPLOAD_REFRESH_MIN_MS,
        Date.parse(probe.expiresAt) - Date.now() - HIGHLIGHT_UPLOAD_REFRESH_EARLY_MS,
      );
    this.refreshTimer = window.setTimeout(() => void this.refresh(uploadId, retries), wait);
  }

  private async refresh(uploadId: string, retries: number): Promise<void> {
    let view: HighlightUploadView | null = null;
    let code: string | null = null;
    try {
      view = await highlightRepository.getUpload(uploadId);
    } catch (failure) {
      code = highlightErrorCodeOf(failure);
    }
    if (useHighlightUploadStore.getState().uploadId !== uploadId) {
      return;
    }
    if (view?.status === HighlightUploadStatus.READY && view.source !== null) {
      this.patch({ probe: view.source });
      this.scheduleRefresh(HIGHLIGHT_UPLOAD_REFRESH_RETRIES);
      return;
    }
    // No answer at all (offline): ask again a few times before giving up.
    if (view === null && code === null && retries > 0) {
      this.scheduleRefresh(retries - 1, HIGHLIGHT_UPLOAD_REFRESH_MIN_MS);
      return;
    }
    this.drop({ kind: HighlightUploadProblemKind.EXPIRED });
  }

  private arm(): AbortController {
    this.controller?.abort();
    this.stopRefresh();
    this.controller = new AbortController();
    return this.controller;
  }

  private stopRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private release(): void {
    this.controller?.abort();
    this.controller = null;
    this.stopRefresh();
    this.file = null;
    this.handle = null;
    this.unlock();
  }

  private patch(change: Partial<HighlightUploadState>): void {
    useHighlightUploadStore.getState().patch(change);
  }

  private readonly warnBeforeUnload = (event: BeforeUnloadEvent): void => {
    event.preventDefault();
    // Older browsers need a value to show their own warning.
    event.returnValue = '';
  };

  private guardUnload(isSending: boolean): void {
    if (typeof window === 'undefined') {
      return;
    }
    if (isSending) {
      window.addEventListener('beforeunload', this.warnBeforeUnload);
    } else {
      window.removeEventListener('beforeunload', this.warnBeforeUnload);
    }
  }
}

export const highlightUploadManager = new HighlightUploadManager();
