import { afterEach, describe, expect, it, vi } from 'vitest';

import type { HighlightFileHandle } from '@/types/highlight-upload.types';
import {
  deleteHighlightFileHandle,
  loadHighlightFileHandle,
  readHighlightFileFromHandle,
  saveHighlightFileHandle,
} from '@/utilities/highlight-file-handle.utility';

/** The few calls of IndexedDB the handle store makes. */
function fakeIndexedDb(): Map<string, unknown> {
  const rows = new Map<string, unknown>();
  const store = {
    put: (value: unknown, key: string) => ({ result: rows.set(key, value) && key }),
    get: (key: string) => ({ result: rows.get(key) }),
    delete: (key: string) => ({ result: void rows.delete(key) }),
    clear: () => ({ result: rows.clear() }),
  };
  const database = {
    createObjectStore: vi.fn(),
    close: vi.fn(),
    transaction: () => {
      const transaction = {
        objectStore: () => store,
        oncomplete: null as (() => void) | null,
        onerror: null,
        onabort: null,
      };
      queueMicrotask(() => queueMicrotask(() => transaction.oncomplete?.()));
      return transaction;
    },
  };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request = { result: database, onsuccess: null as (() => void) | null };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  });
  return rows;
}

afterEach(() => vi.unstubAllGlobals());

describe('the stored file handle', () => {
  it('is saved, loaded, deleted by id, and all deleted without one', async () => {
    const rows = fakeIndexedDb();
    const handle = { name: 'a.mp4' } as unknown as HighlightFileHandle;
    await saveHighlightFileHandle('up1', handle);
    await saveHighlightFileHandle('up2', handle);
    await expect(loadHighlightFileHandle('up1')).resolves.toBe(handle);
    await deleteHighlightFileHandle('up1');
    await expect(loadHighlightFileHandle('up1')).resolves.toBeNull();
    expect(rows.size).toBe(1);
    await deleteHighlightFileHandle();
    expect(rows.size).toBe(0);
  });

  it('does nothing in a browser without IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(loadHighlightFileHandle('up1')).resolves.toBeNull();
    await expect(deleteHighlightFileHandle()).resolves.toBeUndefined();
  });

  it('reads the file only with permission', async () => {
    const file = new File(['x'], 'a.mp4');
    const getFile = vi.fn(() => Promise.resolve(file));
    const handle = (state: string) =>
      ({
        getFile,
        queryPermission: () => Promise.resolve('prompt'),
        requestPermission: () => Promise.resolve(state),
      }) as unknown as HighlightFileHandle;
    await expect(readHighlightFileFromHandle(handle('denied'))).resolves.toBeNull();
    expect(getFile).not.toHaveBeenCalled();
    await expect(readHighlightFileFromHandle(handle('granted'))).resolves.toBe(file);
  });
});
