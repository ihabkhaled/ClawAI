import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { HighlightAnalysisFilesAdapter } from '../adapters/highlight-analysis-files.adapter';

describe('analysis files adapter', () => {
  const files = new HighlightAnalysisFilesAdapter();
  // This spec file is a real file that exists wherever the spec runs.
  const existing = fileURLToPath(import.meta.url);

  it('reads a file only within the bound, checked before it is read', async () => {
    await expect(files.readBounded(existing, 1_000_000)).resolves.toBeInstanceOf(Buffer);
    await expect(files.readBounded(existing, 10)).resolves.toBeNull();
  });

  it('answers null for a missing file and removes a missing file quietly', async () => {
    const missing = `${existing}.missing`;
    await expect(files.readBounded(missing, 10)).resolves.toBeNull();
    await expect(files.remove(missing)).resolves.toBeUndefined();
  });
});
