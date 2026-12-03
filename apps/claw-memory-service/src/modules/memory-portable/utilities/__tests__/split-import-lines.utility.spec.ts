import { MEMORY_IMPORT_MAX_LINES } from '../../constants/memory-portable.constants';
import { splitImportLines } from '../split-import-lines.utility';

describe('splitImportLines', () => {
  it('splits on LF, CRLF and a lone CR, and drops blank lines', () => {
    expect(splitImportLines('a\nb\r\nc\rd\n\n\r\n\re', 100)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('treats a file written with only lone CR (old Mac) as many rows, not one', () => {
    expect(splitImportLines('{"a":1}\r{"b":2}\r{"c":3}', 100)).toEqual([
      '{"a":1}',
      '{"b":2}',
      '{"c":3}',
    ]);
  });

  it('does not count CRLF as two line breaks', () => {
    expect(splitImportLines('a\r\nb', 100)).toEqual(['a', 'b']);
  });

  it('strips one leading UTF-8 BOM so the first row parses', () => {
    const lines = splitImportLines('\uFEFF{"type":"FACT","content":"x"}\n{"type":"FACT"}', 100);
    expect(lines?.[0]).toBe('{"type":"FACT","content":"x"}');
    expect(() => JSON.parse(lines?.[0] ?? '')).not.toThrow();
  });

  it('keeps a BOM-only or empty body as no rows', () => {
    expect(splitImportLines('\uFEFF', 10)).toEqual([]);
    expect(splitImportLines('', 10)).toEqual([]);
  });

  it('does not strip a BOM that is not at the start', () => {
    expect(splitImportLines('a\n\uFEFFb', 10)).toEqual(['a', '\uFEFFb']);
  });

  it('accepts exactly the cap and refuses one more with mixed line endings', () => {
    const endings = ['\n', '\r\n', '\r'];
    const make = (count: number): string =>
      Array.from({ length: count }, (_, i) => `row${String(i)}${endings[i % 3]}`).join('');
    expect(splitImportLines(make(MEMORY_IMPORT_MAX_LINES), MEMORY_IMPORT_MAX_LINES)).toHaveLength(
      MEMORY_IMPORT_MAX_LINES,
    );
    expect(splitImportLines(make(MEMORY_IMPORT_MAX_LINES + 1), MEMORY_IMPORT_MAX_LINES)).toBeNull();
  });

  it('counts blank lines of every ending as nothing toward the cap', () => {
    const blanks = '\r\n\r\r\n\n'.repeat(50_000);
    expect(splitImportLines(`${blanks}only${blanks}`, 1)).toEqual(['only']);
  });
});
