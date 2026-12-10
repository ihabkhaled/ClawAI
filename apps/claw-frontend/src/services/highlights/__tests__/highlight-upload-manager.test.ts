import { HighlightErrorCode, HighlightUploadStatus } from '@claw/shared-types';
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HIGHLIGHT_UPLOAD_OUTAGE_TRIES,
  HIGHLIGHT_UPLOAD_RECORD_KEY,
} from '@/constants/highlight-upload.constants';
import { HighlightUploadPhase, HighlightUploadProblemKind } from '@/enums/highlight.enum';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { highlightUploadManager as manager } from '@/services/highlights/highlight-upload-manager';
import { useAuthStore } from '@/stores/auth.store';
import { useHighlightUploadStore } from '@/stores/highlight-upload.store';
import type { HighlightFileHandle } from '@/types/highlight-upload.types';
import {
  createdUpload,
  resetHighlightUpload,
  uploadSource,
  uploadView,
  videoFile,
} from '@/utilities/__tests__/highlight-upload.fixture';
import {
  deleteHighlightFileHandle,
  loadHighlightFileHandle,
  saveHighlightFileHandle,
} from '@/utilities/highlight-file-handle.utility';
import { readHighlightUploadRecord } from '@/utilities/highlight-upload-record.utility';

vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: {
    createUpload: vi.fn(),
    sendUploadChunk: vi.fn(),
    completeUpload: vi.fn(),
    getUpload: vi.fn(),
    cancelUpload: vi.fn(),
  },
}));
vi.mock('@/utilities/chunked-upload.utility', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  sleep: () => Promise.resolve(),
}));
vi.mock('@/utilities/highlight-video-element-probe.utility', () => ({
  probeHighlightWithVideoElement: () =>
    Promise.resolve({ durationMs: null, width: null, height: null, hasVideo: null }),
}));
// jsdom has no IndexedDB: the handle store is a map here.
vi.mock('@/utilities/highlight-file-handle.utility', () => {
  const handles = new Map<string, unknown>();
  return {
    saveHighlightFileHandle: vi.fn((id: string, handle: unknown) => {
      handles.set(id, handle);
      return Promise.resolve();
    }),
    loadHighlightFileHandle: vi.fn((id: string) => Promise.resolve(handles.get(id) ?? null)),
    deleteHighlightFileHandle: vi.fn((id?: string) => {
      if (id === undefined) {
        handles.clear();
      } else {
        handles.delete(id);
      }
      return Promise.resolve();
    }),
    readHighlightFileFromHandle: vi.fn((handle: { getFile: () => Promise<File> }) =>
      handle.getFile(),
    ),
  };
});

const repo = vi.mocked(highlightRepository);
const choice = {
  userId: 'u1',
  limits: { maxSeconds: 1800, maxBytes: 1000, maxHeight: null, maxPixels: null },
};
const state = () => useHighlightUploadStore.getState();
const phaseIs = (phase: HighlightUploadPhase) => waitFor(() => expect(state().phase).toBe(phase));
const refusal = (code: string) => Object.assign(new Error('refused'), { code });
const ready = uploadView({ status: HighlightUploadStatus.READY, source: uploadSource });

/** The first part is held back until the test lets it go. */
function holdFirstPart(): () => void {
  let release: () => void = () => undefined;
  repo.sendUploadChunk.mockImplementationOnce(
    () => new Promise((resolve) => (release = () => resolve(uploadView()))),
  );
  return () => release();
}

async function startAndHold(handle: HighlightFileHandle | null = null): Promise<void> {
  holdFirstPart();
  void manager.choose(videoFile(), choice, handle);
  await phaseIs(HighlightUploadPhase.UPLOADING);
}

/** What a reload leaves behind: the record and the handle, no File. */
function reload(): void {
  manager.stopForSignOut();
}

function stubLocks(held: boolean): void {
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (_name: string, _options: unknown, work: (lock: object | null) => unknown) =>
        Promise.resolve(work(held ? null : {})),
      query: () => Promise.resolve({ held: held ? [{ name: 'claw-highlight-upload' }] : [] }),
    },
  });
}

beforeEach(() => {
  resetHighlightUpload();
  repo.createUpload.mockResolvedValue(createdUpload);
  repo.sendUploadChunk.mockResolvedValue(uploadView());
  repo.completeUpload.mockResolvedValue(ready);
  repo.getUpload.mockResolvedValue(uploadView({ receivedChunks: [0] }));
  repo.cancelUpload.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
  repo.sendUploadChunk.mockReset();
  Reflect.deleteProperty(navigator, 'locks');
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

describe('pause, resume and stop', () => {
  it('pauses without cancelling on the server, then sends only the missing parts', async () => {
    await startAndHold();
    manager.pause();
    expect(state().phase).toBe(HighlightUploadPhase.PAUSED);
    expect(repo.cancelUpload).not.toHaveBeenCalled();

    repo.sendUploadChunk.mockClear().mockResolvedValue(uploadView());
    manager.resume();
    await phaseIs(HighlightUploadPhase.READY);
    expect(repo.createUpload).toHaveBeenCalledTimes(1);
    expect(repo.sendUploadChunk.mock.calls.map(([, index]) => index)).toEqual([1, 2]);
  });

  it('stops: cancels on the server and forgets the record and the handle', async () => {
    await startAndHold({ getFile: () => Promise.resolve(videoFile()) } as HighlightFileHandle);
    manager.dispose();
    expect(repo.cancelUpload).toHaveBeenCalledWith('up1');
    expect(readHighlightUploadRecord()).toBeNull();
    expect(deleteHighlightFileHandle).toHaveBeenCalledWith('up1');
    expect(state().phase).toBe(HighlightUploadPhase.IDLE);
  });

  it('drops an upload that was created after the user had already stopped', async () => {
    let answer: () => void = () => undefined;
    repo.createUpload.mockImplementationOnce(
      () => new Promise((resolve) => (answer = () => resolve(createdUpload))),
    );
    void manager.choose(videoFile(), choice);
    await phaseIs(HighlightUploadPhase.STARTING);
    manager.dispose();
    answer();
    await waitFor(() => expect(repo.cancelUpload).toHaveBeenCalledWith('up1'));
    expect(state().phase).toBe(HighlightUploadPhase.IDLE);
  });

  it('warns before leaving only while bytes are being sent', async () => {
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await startAndHold();
    expect(leave()).toBe(true);
    manager.pause();
    expect(leave()).toBe(false);
  });

  it('never sends the file name', async () => {
    await manager.choose(videoFile('private-name.mp4'), choice);
    expect(JSON.stringify(repo.createUpload.mock.calls)).not.toContain('private-name');
  });
});

describe('when the upload cannot go on', () => {
  it('says the local file is gone', async () => {
    const file = videoFile();
    let isGone = false;
    const slice = file.slice.bind(file);
    vi.spyOn(file, 'slice').mockImplementation((...range) => {
      if (isGone) {
        throw new DOMException('gone', 'NotReadableError');
      }
      return slice(...range);
    });
    repo.sendUploadChunk.mockImplementationOnce(() => {
      isGone = true;
      return Promise.resolve(uploadView());
    });
    await manager.choose(file, choice);
    expect(state().problem?.kind).toBe(HighlightUploadProblemKind.FILE_GONE);
    expect(state().canRetry).toBe(false);
  });

  it('says the server let it expire, and forgets the record', async () => {
    await startAndHold();
    manager.pause();
    repo.getUpload.mockResolvedValue(uploadView({ status: HighlightUploadStatus.EXPIRED }));
    manager.resume();
    await phaseIs(HighlightUploadPhase.FAILED);
    expect(state().problem?.kind).toBe(HighlightUploadProblemKind.SERVER_GONE);
    expect(readHighlightUploadRecord()).toBeNull();
  });

  it('waits while offline and continues when the connection returns', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    repo.sendUploadChunk
      .mockRejectedValue(new Error('Network Error'))
      .mockName('offline until the first wait');
    const seen: HighlightUploadPhase[] = [];
    const stop = useHighlightUploadStore.subscribe((next) => {
      seen.push(next.phase);
      if (next.phase === HighlightUploadPhase.WAITING) {
        repo.sendUploadChunk.mockResolvedValue(uploadView());
      }
    });
    await manager.choose(videoFile(), choice);
    stop();
    expect(seen).toContain(HighlightUploadPhase.WAITING);
    expect(state().phase).toBe(HighlightUploadPhase.READY);
  });

  it('gives up after a bounded number of offline waits', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    repo.sendUploadChunk.mockRejectedValue(new Error('Network Error'));
    await manager.choose(videoFile(), choice);
    expect(state().phase).toBe(HighlightUploadPhase.FAILED);
    expect(state().canRetry).toBe(true);
    expect(repo.sendUploadChunk.mock.calls.length).toBeLessThan(1000);
  });
});

describe('a server that is restarting', () => {
  const away = (status: number) => Object.assign(new Error('away'), { status });

  it.each([502, 503, 504, 0])('keeps sending through a run of %s answers', async (status) => {
    for (let failures = 0; failures < 12; failures += 1) {
      repo.sendUploadChunk.mockRejectedValueOnce(away(status));
    }
    await manager.choose(videoFile(), choice);
    expect(state().phase).toBe(HighlightUploadPhase.READY);
    expect(repo.createUpload).toHaveBeenCalledTimes(1);
  });

  it('also waits it out when the last part is being confirmed', async () => {
    for (let failures = 0; failures < 8; failures += 1) {
      repo.completeUpload.mockRejectedValueOnce(away(502));
    }
    await manager.choose(videoFile(), choice);
    expect(state().phase).toBe(HighlightUploadPhase.READY);
  });

  it('stops after a fixed number of tries, with Retry', async () => {
    repo.sendUploadChunk.mockRejectedValue(away(502));
    await manager.choose(videoFile(), choice);
    expect(state().phase).toBe(HighlightUploadPhase.FAILED);
    expect(state().canRetry).toBe(true);
    expect(repo.sendUploadChunk).toHaveBeenCalledTimes(HIGHLIGHT_UPLOAD_OUTAGE_TRIES);
  });

  it('does not repeat a refusal that carries a code, even on a 503', async () => {
    repo.sendUploadChunk.mockRejectedValue(
      Object.assign(away(503), { code: HighlightErrorCode.HIGHLIGHT_INVALID_STATE }),
    );
    await manager.choose(videoFile(), choice);
    expect(repo.sendUploadChunk).toHaveBeenCalledTimes(1);
  });
});

describe('sign-out and other users', () => {
  it('stops sending when the session ends but keeps the record for the same user', async () => {
    useAuthStore.setState({ user: { id: 'u1' } as never });
    await startAndHold();
    useAuthStore.setState({ user: null });
    expect(state().phase).toBe(HighlightUploadPhase.IDLE);
    expect(state().fileName).toBeNull();
    expect(repo.cancelUpload).not.toHaveBeenCalled();
    expect(readHighlightUploadRecord()?.ownerUserId).toBe('u1');
  });

  it("never shows another user's upload and deletes what was stored", async () => {
    await startAndHold();
    reload();
    await manager.restore('u2');
    expect(state().phase).toBe(HighlightUploadPhase.IDLE);
    expect(window.localStorage.getItem(HIGHLIGHT_UPLOAD_RECORD_KEY)).toBeNull();
    expect(deleteHighlightFileHandle).toHaveBeenCalledWith(undefined);
    expect(repo.getUpload).not.toHaveBeenCalled();
  });
});

describe('after a reload', () => {
  async function interrupted(handle: HighlightFileHandle | null = null): Promise<void> {
    await startAndHold(handle);
    reload();
    repo.sendUploadChunk.mockClear().mockResolvedValue(uploadView());
  }

  it('asks to continue, with the percent and the server expiry', async () => {
    await interrupted();
    await manager.restore('u1');
    expect(state()).toMatchObject({
      phase: HighlightUploadPhase.NEEDS_FILE,
      isResumePrompt: true,
      percent: 33,
      expiresAt: '2026-12-02T12:00:00.000Z',
      fileName: 'holiday.mp4',
      hasHandle: false,
    });
  });

  it('accepts only the same file and sends only what is missing', async () => {
    await interrupted();
    await manager.restore('u1');
    manager.resumeWith(videoFile('holiday.mp4', 10, 2000), null);
    expect(state().problem?.kind).toBe(HighlightUploadProblemKind.WRONG_FILE);
    expect(state().phase).toBe(HighlightUploadPhase.NEEDS_FILE);
    expect(repo.sendUploadChunk).not.toHaveBeenCalled();

    manager.resumeWith(videoFile(), null);
    await phaseIs(HighlightUploadPhase.READY);
    expect(repo.createUpload).toHaveBeenCalledTimes(1);
    expect(repo.sendUploadChunk.mock.calls.map(([, index]) => index)).toEqual([1, 2]);
  });

  it('continues from the stored handle without picking, then deletes the handle', async () => {
    const handle = { getFile: () => Promise.resolve(videoFile()) } as HighlightFileHandle;
    await interrupted(handle);
    expect(saveHighlightFileHandle).toHaveBeenCalledWith('up1', handle);
    await manager.restore('u1');
    expect(loadHighlightFileHandle).toHaveBeenCalledWith('up1');
    expect(state().hasHandle).toBe(true);
    await manager.continueWithHandle();
    await phaseIs(HighlightUploadPhase.READY);
    expect(deleteHighlightFileHandle).toHaveBeenCalledWith('up1');
  });

  it('refuses a handle whose file has changed', async () => {
    const changed = videoFile('holiday.mp4', 12);
    await interrupted({ getFile: () => Promise.resolve(changed) } as HighlightFileHandle);
    await manager.restore('u1');
    await manager.continueWithHandle();
    expect(state().problem?.kind).toBe(HighlightUploadProblemKind.WRONG_FILE);
    expect(repo.sendUploadChunk).not.toHaveBeenCalled();
  });

  it('says the upload expired when the server no longer has it', async () => {
    await interrupted();
    repo.getUpload.mockRejectedValue(refusal(HighlightErrorCode.HIGHLIGHT_NOT_FOUND));
    await manager.restore('u1');
    expect(state().problem?.kind).toBe(HighlightUploadProblemKind.SERVER_GONE);
    expect(readHighlightUploadRecord()).toBeNull();
  });

  it('keeps asking when the server cannot be reached', async () => {
    await interrupted();
    repo.getUpload.mockRejectedValue(new Error('Network Error'));
    await manager.restore('u1');
    expect(state().phase).toBe(HighlightUploadPhase.NEEDS_FILE);
    expect(readHighlightUploadRecord()).not.toBeNull();
  });
});

describe('two tabs', () => {
  it('creates and sends nothing while another tab holds the upload', async () => {
    stubLocks(true);
    await manager.choose(videoFile(), choice);
    expect(state().problem?.kind).toBe(HighlightUploadProblemKind.OTHER_TAB);
    expect(repo.createUpload).not.toHaveBeenCalled();
    expect(repo.sendUploadChunk).not.toHaveBeenCalled();
  });

  it('does not offer to resume what another tab is sending', async () => {
    await startAndHold();
    reload();
    stubLocks(true);
    await manager.restore('u1');
    expect(state().phase).toBe(HighlightUploadPhase.IDLE);
    expect(readHighlightUploadRecord()).not.toBeNull();
  });
});
