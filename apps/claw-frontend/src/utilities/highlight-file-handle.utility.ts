// The file handle of an unfinished upload, in IndexedDB (a handle cannot go into localStorage).
// Every call is best effort: a browser without IndexedDB or the handle API simply asks for the file.

import {
  HIGHLIGHT_UPLOAD_HANDLE_DB,
  HIGHLIGHT_UPLOAD_HANDLE_STORE,
} from '@/constants/highlight-upload.constants';
import type { HighlightFileHandle } from '@/types/highlight-upload.types';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(HIGHLIGHT_UPLOAD_HANDLE_DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(HIGHLIGHT_UPLOAD_HANDLE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return null;
  }
  try {
    const database = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(HIGHLIGHT_UPLOAD_HANDLE_STORE, mode);
        const request = work(transaction.objectStore(HIGHLIGHT_UPLOAD_HANDLE_STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  } catch {
    return null;
  }
}

export async function saveHighlightFileHandle(
  uploadId: string,
  handle: HighlightFileHandle,
): Promise<void> {
  await run('readwrite', (store) => store.put(handle, uploadId));
}

export async function loadHighlightFileHandle(
  uploadId: string,
): Promise<HighlightFileHandle | null> {
  const found = await run<unknown>('readonly', (store) => store.get(uploadId));
  return typeof found === 'object' && found !== null ? (found as HighlightFileHandle) : null;
}

/** Without an id, every stored handle goes (sign-out). */
export async function deleteHighlightFileHandle(uploadId?: string): Promise<void> {
  await run<unknown>(
    'readwrite',
    (store) =>
      (uploadId === undefined ? store.clear() : store.delete(uploadId)) as IDBRequest<unknown>,
  );
}

/** The file behind a stored handle, after the browser's permission question; null when refused. */
export async function readHighlightFileFromHandle(
  handle: HighlightFileHandle,
): Promise<File | null> {
  const descriptor = { mode: 'read' } as const;
  let permission = (await handle.queryPermission?.(descriptor)) ?? 'granted';
  if (permission !== 'granted') {
    permission = (await handle.requestPermission?.(descriptor)) ?? 'denied';
  }
  return permission === 'granted' ? handle.getFile() : null;
}
