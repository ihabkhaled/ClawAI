import { describe, expect, it } from 'vitest';

import {
  readLaneVendorToolTranscript,
  readVendorToolTranscript,
} from '@/utilities/vendor-tool-sources.utility';

const stored = (sources: unknown): Record<string, unknown> => ({
  vendorTools: { searches: 1, fetches: 0, codeRuns: 0, sources },
});

describe('readVendorToolTranscript', () => {
  it('reads the pages the provider cited into the existing sources badge shape', () => {
    const transcript = readVendorToolTranscript(
      stored([{ url: 'https://example.com/a', title: 'A page' }]),
    );
    expect(transcript).toEqual({
      sources: [{ title: 'A page', url: 'https://example.com/a', snippet: '' }],
    });
  });

  it('claims no pages read and no counts, so the badge only says how many sources there are', () => {
    const transcript = readVendorToolTranscript(
      stored([{ url: 'https://example.com/a', title: 'A' }]),
    );
    expect(transcript?.pagesRead).toBeUndefined();
    expect(transcript?.searchRequestCount).toBeUndefined();
  });

  it('keeps only http and https links, so a stored script or file address is never shown as a link', () => {
    const transcript = readVendorToolTranscript(
      stored([
        { url: 'javascript:alert(1)', title: 'x' },
        { url: 'file:///etc/passwd', title: 'y' },
        { url: 'data:text/html,hi', title: 'z' },
        { url: 'not a url', title: 'w' },
        { url: 'http://example.org/ok', title: 'ok' },
      ]),
    );
    expect(transcript?.sources.map((source) => source.url)).toEqual(['http://example.org/ok']);
  });

  it('lists each address once and drops malformed entries without throwing', () => {
    const transcript = readVendorToolTranscript(
      stored([
        { url: 'https://example.com/a', title: 'first' },
        { url: 'https://example.com/a', title: 'again' },
        { url: 7, title: 'no' },
        null,
        'text',
        { url: 'https://example.com/b' },
      ]),
    );
    expect(transcript?.sources).toEqual([
      { title: 'first', url: 'https://example.com/a', snippet: '' },
      { title: '', url: 'https://example.com/b', snippet: '' },
    ]);
  });

  it('is null when there is no vendorTools entry, no sources, or odd metadata', () => {
    expect(readVendorToolTranscript(null)).toBeNull();
    expect(readVendorToolTranscript(undefined)).toBeNull();
    expect(readVendorToolTranscript({})).toBeNull();
    expect(readVendorToolTranscript({ vendorTools: 'x' })).toBeNull();
    expect(readVendorToolTranscript(stored([]))).toBeNull();
    expect(readVendorToolTranscript(stored('nope'))).toBeNull();
  });
});

describe('readLaneVendorToolTranscript', () => {
  it('reads a Compare lane from its stored message', () => {
    const transcript = readLaneVendorToolTranscript({
      message: { metadata: stored([{ url: 'https://example.com/a', title: 'A' }]) },
    });
    expect(transcript?.sources).toHaveLength(1);
  });

  it('is null for a lane with no message or no metadata', () => {
    expect(readLaneVendorToolTranscript({})).toBeNull();
    expect(readLaneVendorToolTranscript({ message: {} })).toBeNull();
    expect(readLaneVendorToolTranscript({ message: { metadata: 'x' } })).toBeNull();
  });
});
