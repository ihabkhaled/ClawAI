// OpenDocument and EPUB (rule 73): a ZIP that names its own type in its first part. "It is a ZIP" is
// not enough to accept one, and a macro folder refuses it, like vbaProject.bin does for Office.

import JSZip from 'jszip';

import { inspectMarkedPackage, isMarkedPackageMimeType } from '../marked-package-check.utility';

const ODT = 'application/vnd.oasis.opendocument.text';
const EPUB = 'application/epub+zip';

type Part = [name: string, body: string];

async function pack(
  parts: Part[],
  markerCompression: 'STORE' | 'DEFLATE' = 'STORE',
): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, body] of parts) {
    const compression = name === 'mimetype' ? markerCompression : 'DEFLATE';
    zip.file(name, body, { compression, createFolders: false });
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('inspectMarkedPackage', () => {
  it.each([
    [ODT, 'content.xml'],
    [EPUB, 'META-INF/container.xml'],
  ])('accepts a real %s', async (mimeType, part) => {
    const bytes = await pack([
      ['mimetype', mimeType],
      [part, '<x/>'],
    ]);

    expect(isMarkedPackageMimeType(mimeType)).toBe(true);
    expect(inspectMarkedPackage(bytes, mimeType).valid).toBe(true);
  });

  it.each<[string, Part[], 'STORE' | 'DEFLATE', string]>([
    ['another type inside', [['mimetype', EPUB]], 'STORE', 'package_type_mismatch'],
    ['no marker (a plain ZIP)', [['content.xml', '<x/>']], 'STORE', 'package_unreadable'],
    [
      'a marker that is not the first part',
      [
        ['content.xml', '<x/>'],
        ['mimetype', ODT],
      ],
      'STORE',
      'package_type_mismatch',
    ],
    ['a packed marker', [['mimetype', ODT.padEnd(400)]], 'DEFLATE', 'package_type_mismatch'],
    [
      'Basic macros',
      [
        ['mimetype', ODT],
        ['Basic/Standard/Module1.xml', '<x/>'],
      ],
      'STORE',
      'package_macros',
    ],
    [
      'scripts, however they are written',
      [
        ['mimetype', ODT],
        ['SCRIPTS/python/a.py', 'x'],
      ],
      'STORE',
      'package_macros',
    ],
  ])('refuses %s', async (_label, parts, compression, reason) => {
    expect(inspectMarkedPackage(await pack(parts, compression), ODT)).toEqual({
      valid: false,
      reason,
    });
  });

  it('refuses bytes that are no package at all', () => {
    expect(inspectMarkedPackage(Buffer.from('PK'), ODT).valid).toBe(false);
  });
});
