import { FileOrigin } from '@claw/shared-types';

import { linkProvenance, provenanceToKeep, readProvenance } from '../file-provenance.utility';

describe('where a stored file came from', () => {
  it('a row without the column is an ordinary upload, and nothing is copied from it', () => {
    expect(readProvenance(null)).toEqual({ origin: FileOrigin.UPLOAD });
    expect(readProvenance(undefined)).toEqual({ origin: FileOrigin.UPLOAD });
    expect(provenanceToKeep(null)).toBeUndefined();
  });

  it.each([{ origin: 'moon' }, 'platform', 7, [], {}, { origin: 'upload', extra: true }])(
    'a value that cannot be read (%j) counts as the strictest origin',
    (value) => {
      expect(readProvenance(value)).toEqual({ origin: FileOrigin.PLATFORM });
      expect(provenanceToKeep(value)).toEqual({ origin: FileOrigin.PLATFORM });
    },
  );

  it('keeps a hash of a link, never the link', () => {
    const address = 'https://example.org/file?signature=abc';
    const { origin, sourceHash } = linkProvenance(address);

    expect(origin).toBe(FileOrigin.LINK);
    expect(sourceHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(JSON.stringify(linkProvenance(address))).not.toContain('example');
    expect(readProvenance(linkProvenance(address))).toEqual(linkProvenance(address));
  });
});
