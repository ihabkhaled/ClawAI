// Rule 73 / ADR-262 addendum (2026-12-03, G8): a .docx / .xlsx / .pptx is a ZIP of XML parts. The magic-byte check
// proves only "it is a ZIP". This check reads the central directory (no extraction) and refuses a package that
// carries a macro project (vbaProject.bin) or an EXTERNAL relationship that is not a plain hyperlink
// (oleObject, externalLink, attachedTemplate, linked image ...): those are the fetch-on-open and run-on-open doors.

import JSZip from 'jszip';
import { inspectOoxmlPackage } from '../ooxml-package-check.utility';

const CONTENT_TYPES =
  '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (...items: string[]): string =>
  `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join('')}</Relationships>`;

const pack = async (
  entries: Record<string, string | Buffer>,
  compression: 'DEFLATE' | 'STORE' = 'DEFLATE',
): Promise<Buffer> => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  for (const [name, body] of Object.entries(entries)) {
    zip.file(name, body);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression });
};

describe('inspectOoxmlPackage', () => {
  it('accepts a clean document, hyperlinks to the web included', async () => {
    const buffer = await pack({
      'word/document.xml': '<w:document/>',
      'word/_rels/document.xml.rels': rels(
        `<Relationship Id="r1" Type="${REL}/styles" Target="styles.xml"/>`,
        `<Relationship Id="r2" Type="${REL}/hyperlink" Target="https://example.org/" TargetMode="External"/>`,
        `<Relationship Id="r3" Type="${REL}/oleObject" Target="embeddings/oleObject1.bin" TargetMode="Internal"/>`,
        `<Relationship Id="r4" Type="${REL}/image" Target="media/image1.png"/>`,
      ),
    });
    expect(inspectOoxmlPackage(buffer)).toEqual({ valid: true, reason: 'ooxml_package_ok' });
  });

  it('accepts a clean package whose parts are stored, not deflated', async () => {
    const buffer = await pack({ 'xl/workbook.xml': '<workbook/>' }, 'STORE');
    expect(inspectOoxmlPackage(buffer).valid).toBe(true);
  });

  it.each([
    'word/vbaProject.bin',
    'xl/vbaProject.bin',
    'ppt/vbaProject.bin',
    'word/VBAPROJECT.BIN',
  ])('refuses a package carrying a macro project (%s)', async (name) => {
    const buffer = await pack({
      'word/document.xml': '<w:document/>',
      [name]: Buffer.from([1, 2]),
    });
    expect(inspectOoxmlPackage(buffer)).toEqual({ valid: false, reason: 'ooxml_macro_project' });
  });

  it.each([
    ['oleObject', 'file:///\\\\attacker\\share\\payload'],
    ['attachedTemplate', 'https://evil.example/template.dotm'],
    ['externalLink', 'https://evil.example/book.xlsx'],
    ['image', 'https://tracker.example/pixel.png'],
    ['frame', 'https://evil.example/frame.html'],
  ])('refuses an external %s relationship', async (type, target) => {
    const buffer = await pack({
      'word/document.xml': '<w:document/>',
      'word/_rels/settings.xml.rels': rels(
        `<Relationship Id="r1" Type="${REL}/${type}" Target="${target}" TargetMode="External"/>`,
      ),
    });
    expect(inspectOoxmlPackage(buffer)).toEqual({
      valid: false,
      reason: 'ooxml_external_relationship',
    });
  });

  it('reads attributes in any order, with single quotes, and in a root relationship part', async () => {
    const buffer = await pack({
      '_rels/.rels': rels(
        `<Relationship TargetMode='External' Target='https://evil.example/t' Type='${REL}/attachedTemplate' Id='r1'/>`,
      ),
    });
    expect(inspectOoxmlPackage(buffer).reason).toBe('ooxml_external_relationship');
  });

  it('refuses an external relationship that names no type at all', async () => {
    const buffer = await pack({
      '_rels/.rels': rels(
        '<Relationship Id="r1" Target="https://evil.example/" TargetMode="External"/>',
      ),
    });
    expect(inspectOoxmlPackage(buffer).valid).toBe(false);
  });

  it('does not let a hyperlink-looking type hide a different type', async () => {
    const buffer = await pack({
      '_rels/.rels': rels(
        `<Relationship Id="r1" Type="${REL}/hyperlink/oleObject" Target="https://evil.example/" TargetMode="External"/>`,
      ),
    });
    expect(inspectOoxmlPackage(buffer).valid).toBe(false);
  });

  it('accepts the whole hyperlink type URI of the ISO strict namespace', async () => {
    const buffer = await pack({
      '_rels/.rels': rels(
        '<Relationship Id="r1" Type="http://purl.oclc.org/ooxml/officeDocument/relationships/hyperlink" Target="https://example.org/" TargetMode="External"/>',
      ),
    });
    expect(inspectOoxmlPackage(buffer).valid).toBe(true);
  });

  it('refuses a relationship part that inflates past its cap (no full extraction)', async () => {
    const buffer = await pack({ 'word/_rels/document.xml.rels': ' '.repeat(3 * 1024 * 1024) });
    expect(buffer.length).toBeLessThan(100 * 1024);
    expect(inspectOoxmlPackage(buffer)).toEqual({
      valid: false,
      reason: 'ooxml_relationship_part_too_large',
    });
  });

  it('refuses a package with more parts than a document can have', async () => {
    const zip = new JSZip();
    for (let index = 0; index < 5001; index += 1) {
      zip.file(`word/media/p${String(index)}.xml`, 'x');
    }
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
    expect(inspectOoxmlPackage(buffer)).toEqual({ valid: false, reason: 'ooxml_too_many_parts' });
  });

  it('refuses bytes that are not a readable ZIP: Office may open what this reader cannot (fail closed)', () => {
    const junk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40, 1)]);
    expect(inspectOoxmlPackage(junk)).toEqual({ valid: false, reason: 'ooxml_package_unreadable' });
    expect(inspectOoxmlPackage(Buffer.alloc(0)).valid).toBe(false);
  });
});

// Structure confusion (security review): a package this reader cannot establish with certainty is refused.
describe('inspectOoxmlPackage: structure it cannot trust is refused', () => {
  const UNREADABLE = { valid: false, reason: 'ooxml_package_unreadable' };
  const base = (): Promise<Buffer> => pack({ 'word/document.xml': '<w:document/>' }, 'STORE');
  const endAt = (buffer: Buffer): number =>
    buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  /** Replaces every occurrence of `from` with the same-length `to`: used to desync names. */
  const patchAll = (buffer: Buffer, from: string, to: string): Buffer => {
    const copy = Buffer.from(buffer);
    for (let at = copy.indexOf(from); at !== -1; at = copy.indexOf(from, at + 1)) {
      copy.write(to, at);
    }
    return copy;
  };

  it('accepts the clean package these cases are cut from', async () => {
    expect(inspectOoxmlPackage(await base()).valid).toBe(true);
  });

  it.each([
    ['the entry count at the ZIP64 sentinel', 10, 0xffff, 2],
    ['the entries-on-disk count at the ZIP64 sentinel', 8, 0xffff, 2],
    ['the directory size at the ZIP64 sentinel', 12, 0xffffffff, 4],
    ['the directory offset at the ZIP64 sentinel', 16, 0xffffffff, 4],
    ['a second disk number', 4, 1, 2],
    ['a comment length that does not end the file', 20, 5, 2],
    ['a directory offset past the end record', 16, 0x7fffffff, 4],
  ])('refuses %s', async (_label, offset, value, size) => {
    const buffer = await base();
    const at = endAt(buffer) + offset;
    if (size === 2) buffer.writeUInt16LE(value, at);
    else buffer.writeUInt32LE(value, at);
    expect(inspectOoxmlPackage(buffer)).toEqual(UNREADABLE);
  });

  it('refuses a ZIP64 end locator even when the 32-bit fields look ordinary', async () => {
    const buffer = await base();
    const end = endAt(buffer);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    const withLocator = Buffer.concat([buffer.subarray(0, end), locator, buffer.subarray(end)]);
    expect(inspectOoxmlPackage(withLocator)).toEqual(UNREADABLE);
  });

  it('refuses a truncated end record and a file with no end record', async () => {
    const buffer = await base();
    expect(inspectOoxmlPackage(buffer.subarray(0, buffer.length - 5))).toEqual(UNREADABLE);
    expect(inspectOoxmlPackage(buffer.subarray(0, endAt(buffer)))).toEqual(UNREADABLE);
  });

  it('refuses two end records: a decoy hidden in the comment', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document/>');
    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      comment: 'PK decoy end record bytes',
    });
    expect(inspectOoxmlPackage(buffer)).toEqual(UNREADABLE);
  });

  it('refuses an entry whose central name differs from its local header (a macro behind a decoy name)', async () => {
    const zip = new JSZip();
    zip.file('word/vbaProject.bin', Buffer.from([1]));
    const real = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
    const centralAt = real.lastIndexOf('word/vbaProject.bin');
    const confused = Buffer.from(real);
    confused.write('word/decoy-docs.xml', centralAt);
    expect(inspectOoxmlPackage(confused)).toEqual(UNREADABLE);
  });

  it('refuses two parts with the same name: a vbaProject.bin hidden by a decoy it was renamed from', async () => {
    const zip = new JSZip();
    zip.file('word/vbaProject.bin', Buffer.from([1]));
    zip.file('word/vbaProjecX.bin', Buffer.from([2]));
    const buffer = patchAll(
      await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }),
      'vbaProjecX',
      'vbaProject',
    );
    const verdict = inspectOoxmlPackage(buffer);
    expect(verdict.valid).toBe(false);
  });

  it('refuses two parts whose names differ only in case', async () => {
    const buffer = await pack({ 'word/A.xml': 'x', 'word/a.xml': 'y' }, 'STORE');
    expect(inspectOoxmlPackage(buffer)).toEqual(UNREADABLE);
  });

  it.each([
    ['a backslash', 'word\\vbaProject.bin'],
    ['a parent segment', 'word/../vbaProject.bin'],
    ['an absolute path', '/word/document2.xml'],
    ['a drive', 'C:word.xml'],
  ])('refuses a part name with %s', async (_label, name) => {
    const buffer = await pack({ [name]: 'x' }, 'STORE');
    expect(inspectOoxmlPackage(buffer)).toEqual(UNREADABLE);
  });

  it('refuses a part name longer than a document needs', async () => {
    const buffer = await pack({ [`word/${'n'.repeat(600)}.xml`]: 'x' }, 'STORE');
    expect(inspectOoxmlPackage(buffer)).toEqual(UNREADABLE);
  });
});

// Parser differentials (security review): what Word, Excel or LibreOffice read as External must be refused here
// too, whatever the spelling. Each case below is a package those readers would open.
describe('inspectOoxmlPackage: relationship spellings a regex would miss', () => {
  const EVIL = `${REL}/oleObject`;
  const external = (attributes: string): string => `<Relationship ${attributes}/>`;

  const refusedAs = async (part: string | Buffer, reason: string): Promise<void> => {
    const buffer = await pack({ 'word/_rels/document.xml.rels': part });
    expect(inspectOoxmlPackage(buffer)).toEqual({ valid: false, reason });
  };

  it.each([
    [
      'an entity-encoded TargetMode value',
      `Id="1" Type="${EVIL}" Target="x" TargetMode="Ext&#101;rnal"`,
    ],
    ['a hex entity in the value', `Id="1" Type="${EVIL}" Target="x" TargetMode="&#x45;xternal"`],
    [
      'an entity in the Type',
      `Id="1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperl&#105;nk" Target="x" TargetMode="External"`,
    ],
    [
      'an &amp; in the Target',
      `Id="1" Type="${REL}/hyperlink" Target="https://a/?b=1&amp;c=2" TargetMode="External"`,
    ],
  ])('refuses %s (no entity is ever legitimate in a Relationship)', async (_label, attributes) => {
    await refusedAs(rels(external(attributes)), 'ooxml_relationship_part_unreadable');
  });

  it.each([
    ['a > inside an earlier value', `Id="a>b" Type="${EVIL}" Target="x" TargetMode="External"`],
    [
      'newlines, tabs and spaces around every token',
      `\n\tId = "1"\r\n Type\n=\n'${EVIL}'\t Target='x' TargetMode\n=\n"External"\n`,
    ],
    [
      'padding and capitals in the value',
      `Id="1" Type="${EVIL}" Target="x" TargetMode=" EXTERNAL "`,
    ],
    ['a prefixed attribute name', `Id="1" Type="${EVIL}" Target="x" r:TargetMode="External"`],
    ['an unknown TargetMode value', `Id="1" Type="${EVIL}" Target="x" TargetMode="Remote"`],
    [
      'a hyperlink type that is only a last segment',
      `Id="1" Type="https://evil.example/hyperlink" Target="x" TargetMode="External"`,
    ],
    [
      'a padded and upper-cased image type',
      `Id="1" Type=" ${REL.toUpperCase()}/IMAGE " Target="x" TargetMode="External"`,
    ],
  ])('refuses External with %s', async (_label, attributes) => {
    await refusedAs(rels(external(attributes)), 'ooxml_external_relationship');
  });

  it('reads a prefixed element name and a closing-tag pair the same way', async () => {
    await refusedAs(
      '<p:Relationships xmlns:p="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<p:Relationship Id="1" Type="${EVIL}" Target="x" TargetMode="External"></p:Relationship></p:Relationships>`,
      'ooxml_external_relationship',
    );
  });

  it.each([
    [
      'a duplicate TargetMode',
      `Id="1" Type="${EVIL}" Target="x" TargetMode="Internal" TargetMode="External"`,
    ],
    ['an unquoted value', `Id="1" Type="${EVIL}" Target="x" TargetMode=External`],
    ['an unterminated quote', `Id="1" Type="${EVIL}" Target="x" TargetMode="External`],
    ['a < inside a value', `Id="1" Type="${EVIL}" Target="a<b" TargetMode="External"`],
  ])('refuses a part with %s (does not parse)', async (_label, attributes) => {
    await refusedAs(rels(external(attributes)), 'ooxml_relationship_part_unreadable');
  });

  it.each([
    [
      'a DOCTYPE with an entity',
      `<!DOCTYPE r [<!ENTITY e "External">]>${rels(external(`Id="1" Type="${EVIL}" Target="x" TargetMode="&e;"`))}`,
    ],
    ['a DOCTYPE alone', `<!DOCTYPE r>${rels('')}`],
    ['a lower-case doctype', `<!doctype r>${rels('')}`],
    ['a comment', `${rels('')}<!-- <Relationship Id="1" TargetMode="Internal"/> -->`],
    [
      'a CDATA section',
      `<Relationships><![CDATA[ <Relationship TargetMode="Internal"/> ]]></Relationships>`,
    ],
    ['a processing instruction after the declaration', `<?xml version="1.0"?><?pi x?>${rels('')}`],
    [
      'a declared encoding Word does not read as UTF',
      `<?xml version="1.0" encoding="UTF-7"?>${rels('')}`,
    ],
    ['a declared legacy encoding', `<?xml version="1.0" encoding="iso-8859-1"?>${rels('')}`],
    ['a NUL byte', `${rels('')}\0`],
  ])('refuses a part with %s', async (_label, part) => {
    await refusedAs(part, 'ooxml_relationship_part_unreadable');
  });

  it('decodes a UTF-16 part before judging it (an external oleObject in UTF-16LE and BE is refused)', async () => {
    const text = `<?xml version="1.0" encoding="UTF-16"?><Relationships>${external(`Id="1" Type="${EVIL}" Target="x" TargetMode="External"`)}</Relationships>`;
    const little = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    const big = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()]);
    await refusedAs(little, 'ooxml_external_relationship');
    await refusedAs(big, 'ooxml_external_relationship');
  });

  it('accepts a clean UTF-16 and a BOM-prefixed UTF-8 hyperlink part', async () => {
    const clean = rels(
      external(
        `Id="1" Type="${REL}/hyperlink" Target="https://example.org/" TargetMode="External"`,
      ),
    );
    const little = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(clean, 'utf16le')]);
    const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(clean)]);
    for (const part of [little, withBom]) {
      const buffer = await pack({ 'word/_rels/document.xml.rels': part });
      expect(inspectOoxmlPackage(buffer).valid).toBe(true);
    }
  });

  it('refuses a UTF-16 part with no BOM, and bytes that are not valid UTF-8', async () => {
    await refusedAs(Buffer.from(rels(''), 'utf16le'), 'ooxml_relationship_part_unreadable');
    await refusedAs(Buffer.from([0x3c, 0xc3, 0x28, 0x3e]), 'ooxml_relationship_part_unreadable');
  });

  it('accepts a clean document with an external hyperlink, internal oleObject and quotes of both kinds', async () => {
    const part = rels(
      `<Relationship Id="1" Type="${REL}/hyperlink" Target="https://example.org/a?b=1" TargetMode='External'/>` +
        `<Relationship Id="2" Type="${EVIL}" Target="embeddings/o.bin"/>`,
    );
    const buffer = await pack({ 'word/_rels/document.xml.rels': part });
    expect(inspectOoxmlPackage(buffer)).toEqual({ valid: true, reason: 'ooxml_package_ok' });
  });
});
