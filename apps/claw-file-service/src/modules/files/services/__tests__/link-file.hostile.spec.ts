import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkFileFormat, LinkFileResultCode, Permission } from '@claw/shared-types';

import { downloadLink } from '../../../../common/utilities/link-download.utility';
import { fileSlots } from '../../__tests__/support/file-slots.helper';
import { LinkFileService } from '../link-file.service';

// A small hostile file must not cost the service its memory or its event loop (ADR-315).

vi.mock('../../../../common/utilities/link-download.utility', () => ({ downloadLink: vi.fn() }));

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAIN_PART =
  '<?xml version="1.0"?><Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>';

function setup(overrides: Record<string, number> = {}) {
  const files = {
    scanBeforeUse: vi.fn(),
    readOwnedFile: vi.fn(),
    createInternalFile: vi.fn(async (body: { filename: string; mimeType: string }) => ({
      id: 'out-1',
      ...body,
      sizeBytes: 1,
    })),
  };
  const settings = {
    get: (definition: { key: string; default: unknown }) =>
      overrides[definition.key] ?? definition.default,
  };
  const entitlements = {
    getEntitlements: vi.fn(async () => ({ isAdmin: false, permissions: [Permission.FILES_USE] })),
  };
  return new LinkFileService(
    files as never,
    settings as never,
    entitlements as never,
    fileSlots(entitlements),
  );
}

async function deliver(
  content: Buffer | string,
  name: string,
  mime: string,
  format: LinkFileFormat,
  overrides: Record<string, number> = {},
) {
  const url = `https://example.com/${name}`;
  vi.mocked(downloadLink).mockResolvedValue({
    ok: true,
    buffer: Buffer.from(content),
    contentType: mime,
    finalUrl: url,
    dispositionName: '',
  });
  return setup(overrides).deliver({ userId: 'u1', url, format });
}

async function workbook(rows: string, shared = ''): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', MAIN_PART);
  zip.file(
    'xl/workbook.xml',
    '<workbook><sheets><sheet name="S" sheetId="1"/></sheets></workbook>',
  );
  if (shared !== '') {
    zip.file('xl/sharedStrings.xml', shared);
  }
  zip.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData>${rows}</sheetData></worksheet>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const inline = (reference: string, value: string): string =>
  `<c r="${reference}" t="inlineStr"><is><t>${value}</t></is></c>`;

const tableLines = (markdown: string): string[] =>
  markdown.split('\n').filter((line) => line.startsWith('|'));

const cellsOf = (markdown: string): number =>
  tableLines(markdown).reduce((sum, line) => sum + line.split(' | ').length, 0);

beforeEach(() => vi.mocked(downloadLink).mockReset());

describe('a workbook with cells in the last column', () => {
  it('keeps the limit on columns and says content was left out', async () => {
    const rows = Array.from({ length: 1_000 }, (_, index) => {
      const at = String(index + 1);
      return `<row r="${at}">${inline(`A${at}`, 'x')}${inline(`XFD${at}`, 'z')}</row>`;
    }).join('');

    const result = await deliver(await workbook(rows), 'w.xlsx', XLSX_MIME, LinkFileFormat.PDF);

    expect(result.render?.truncated).toBe(true);
    expect(result.render?.markdown.length).toBeLessThan(100_000);
  }, 30_000);

  it('refuses honestly when every cell is past the limit', async () => {
    const rows = `<row r="1">${inline('XFD1', 'z')}</row>`;

    const result = await deliver(await workbook(rows), 'w.xlsx', XLSX_MIME, LinkFileFormat.PDF);

    expect(result.code).toBe(LinkFileResultCode.TABLE_TOO_LARGE);
  });
});

describe('a small CSV that would pad into millions of cells', () => {
  it('cuts the columns and the cells', async () => {
    const csv = `a${',x'.repeat(2_000)}\n${'y\n'.repeat(2_000)}`;

    const result = await deliver(csv, 'w.csv', 'text/csv', LinkFileFormat.XLSX);

    expect(result.render?.truncated).toBe(true);
    expect(cellsOf(result.render?.markdown ?? '')).toBeLessThanOrEqual(51_000);
  }, 30_000);

  it('stops reading a long CSV at the cell limit', async () => {
    const result = await deliver('a,b\n'.repeat(500_000), 'l.csv', 'text/csv', LinkFileFormat.XLSX);

    expect(result.render?.truncated).toBe(true);
    expect(cellsOf(result.render?.markdown ?? '')).toBeLessThanOrEqual(51_000);
  }, 30_000);
});

describe('a long text file', () => {
  it('stops at the render limit and says so', async () => {
    const result = await deliver(
      'a\n\n'.repeat(100_000),
      'n.txt',
      'text/plain',
      LinkFileFormat.PDF,
      {
        'file.link.maxRenderChars': 20_000,
      },
    );

    expect(result.render?.truncated).toBe(true);
    expect(result.render?.markdown.length).toBeLessThanOrEqual(20_100);
  });
});

describe('a workbook that repeats one huge shared string', () => {
  it('is cut instead of building a string too long to exist', async () => {
    const shared = `<sst><si><t>${'a'.repeat(1_000_000)}</t></si></sst>`;
    const rows = Array.from(
      { length: 600 },
      (_, index) =>
        `<row r="${String(index + 1)}"><c r="A${String(index + 1)}" t="s"><v>0</v></c></row>`,
    ).join('');

    const result = await deliver(
      await workbook(rows, shared),
      's.xlsx',
      XLSX_MIME,
      LinkFileFormat.TXT,
    );

    expect(result.code).toBe(LinkFileResultCode.DELIVERED);
  }, 30_000);
});

describe('the renderer is never given a table it cannot afford', () => {
  it('keeps a paged document to fewer cells than a workbook', async () => {
    const result = await deliver('a,b\n'.repeat(30_000), 'l.csv', 'text/csv', LinkFileFormat.PDF);

    expect(result.render?.truncated).toBe(true);
    expect(cellsOf(result.render?.markdown ?? '')).toBeLessThanOrEqual(10_500);
  });

  const wide = `|${'a|'.repeat(1_000)}\n|${'-|'.repeat(1_000)}\n${'y\n'.repeat(1_000)}`;

  it.each([
    ['a Markdown file', wide, 'w.md', 'text/markdown'],
    ['a quoted table', wide.replaceAll(/^/gmu, '> '), 'q.md', 'text/markdown'],
    [
      'a web page whose lines make a table',
      `<html><body><p>|${'a|'.repeat(1_000)}<br>|${'-|'.repeat(1_000)}<br>${'y<br>'.repeat(1_000)}</p></body></html>`,
      'p.html',
      'text/html',
    ],
  ])('refuses %s with a huge table', async (_label, content, name, mime) => {
    const result = await deliver(content, name, mime, LinkFileFormat.PDF);

    expect(result.code).toBe(LinkFileResultCode.TABLE_TOO_LARGE);
  });

  it('renders an ordinary Markdown table as before', async () => {
    const result = await deliver(
      '| a | b |\n|---|---|\n| 1 | 2 |',
      'o.md',
      'text/markdown',
      LinkFileFormat.PDF,
    );

    expect(result.render?.markdown).toContain('| 1 | 2 |');
    expect(result.render?.truncated).toBe(false);
  });
});
