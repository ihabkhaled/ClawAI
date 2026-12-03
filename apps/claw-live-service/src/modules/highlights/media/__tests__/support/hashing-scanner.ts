/* eslint-disable security/detect-non-literal-fs-filename -- a file in the spec's own temp directory */
// A fake HighlightSourceScanPort for specs whose download is not a real video: it clears every file and returns
// the sha256 of the bytes it was shown, like the real scanner (the scan pass hashes what it reads).

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export function hashingScanner(): {
  scanDownloaded: (path: string) => Promise<{ sha256: string }>;
} {
  return {
    scanDownloaded: async (path: string): Promise<{ sha256: string }> => ({
      sha256: createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
    }),
  };
}
