/**
 * The bytes of a (sliced) file. Rejects when the file on the device can no longer be read: the
 * browser refuses a File that was deleted, moved or changed after it was chosen.
 */
export function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(new Uint8Array(reader.result as ArrayBuffer)));
    reader.addEventListener('error', () => reject(reader.error ?? new Error('unreadable')));
    reader.readAsArrayBuffer(blob);
  });
}

/** True when the first byte of the file can still be read. */
export async function isBlobReadable(blob: Blob): Promise<boolean> {
  try {
    await readBlobBytes(blob.slice(0, 1));
    return true;
  } catch {
    return false;
  }
}
