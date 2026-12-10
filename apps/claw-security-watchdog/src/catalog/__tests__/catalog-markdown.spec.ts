import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { renderDetectorCatalogMarkdown } from '../catalog-markdown';
import { DETECTOR_CATALOG } from '../detector-catalog';

const DOC_PATH = fileURLToPath(
  new URL('../../../../../docs/04-backend/watchdog-detector-catalog.md', import.meta.url),
);

describe('renderDetectorCatalogMarkdown', () => {
  const markdown = renderDetectorCatalogMarkdown();

  it('has one section per catalog entry', () => {
    for (const kind of Object.keys(DETECTOR_CATALOG)) {
      expect(markdown).toContain(`### \`${kind}\`\n`);
    }
    expect(markdown.match(/^### /gm)).toHaveLength(Object.keys(DETECTOR_CATALOG).length);
  });

  it('shows the dashboard severity', () => {
    expect(markdown).toContain('- Dashboard severity: stored as confirmed-threat: critical');
    expect(markdown).toContain('- Dashboard severity: always critical');
  });

  // Regenerate: UPDATE_CATALOG_DOC=1 npx vitest run src/catalog
  it('matches the committed document', () => {
    /* eslint-disable security/detect-non-literal-fs-filename -- DOC_PATH is built from a literal. */
    if (process.env['UPDATE_CATALOG_DOC'] === '1') writeFileSync(DOC_PATH, markdown, 'utf8');
    const committed = readFileSync(DOC_PATH, 'utf8');
    /* eslint-enable security/detect-non-literal-fs-filename */
    expect(committed.replace(/\r\n/g, '\n')).toBe(markdown);
  });
});
