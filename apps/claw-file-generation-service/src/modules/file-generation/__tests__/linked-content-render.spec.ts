import { plainTextToMarkdown, tableToMarkdown } from '@claw/shared-utilities';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { FileExecutionManager } from '../managers/file-execution.manager';

// Opens the files the renderer makes from the content file-service hands it (ADR-315).

const manager = new FileExecutionManager();

const part = async (buffer: Buffer, path: string): Promise<string> =>
  (await (await JSZip.loadAsync(buffer)).file(path)?.async('string')) ?? '';

const ROWS = [
  ['name', 'note'],
  ['Pen, blue', 'a|b'],
  ['*star*', '# one'],
];

const TEXT = '# not a heading\n- not a list\n\n  indented <b>tag</b>';

describe('a CSV as a workbook', () => {
  it('keeps one value per cell, with its characters', async () => {
    const workbook = await manager.convert(tableToMarkdown(ROWS), 'XLSX', 'prices');
    const sheet = await part(workbook, 'xl/worksheets/sheet1.xml');

    const cells = [...sheet.matchAll(/<t xml:space="preserve">([^<]*)<\/t>/gu)].map(
      (match) => match[1],
    );
    expect(cells).toEqual(['name', 'note', 'Pen, blue', 'a|b', '*star*', '# one']);
    expect(sheet.match(/<row /gu)).toHaveLength(3);
  });
});

describe('plain text as a document', () => {
  it('keeps its lines and its characters in DOCX', async () => {
    const docx = await manager.convert(plainTextToMarkdown(TEXT), 'DOCX', 'notes');
    const xml = await part(docx, 'word/document.xml');

    expect(xml).toContain('# not a heading');
    expect(xml).toContain('- not a list');
    expect(xml).toContain('&lt;b&gt;tag&lt;/b&gt;');
    expect(xml).toMatch(/# not a heading.*<w:br\/>.*- not a list/su);
  });

  it('keeps its lines and its characters in HTML', async () => {
    const html = (await manager.convert(plainTextToMarkdown(TEXT), 'HTML', 'notes')).toString();

    expect(html).toMatch(/# not a heading<br\s*\/?>\s*- not a list/u);
    expect(html).toContain('&lt;b&gt;tag&lt;/b&gt;');
    expect(html).not.toContain('<li>');
  });

  it('renders a PDF', async () => {
    const pdf = await manager.convert(plainTextToMarkdown(TEXT), 'PDF', 'notes');

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
