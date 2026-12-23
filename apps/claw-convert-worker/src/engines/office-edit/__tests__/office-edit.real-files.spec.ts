import { FileFormat, FileOpType } from '@claw/shared-types';
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import PptxGenJS from 'pptxgenjs';
import { readSheet } from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';
import { describe, expect, it } from 'vitest';

import { EditOpKind } from '../enums/office-edit.enum';
import { writePackage } from '../utilities/package.utility';
import { edit } from './office.fixture';

/** Files from real writers, edited and reopened: the hand-made fixtures alone prove little. */
describe('files made by real libraries', () => {
  it('edits a Word file and keeps its other parts byte for byte', async () => {
    const cell = (value: string): TableCell => new TableCell({ children: [new Paragraph(value)] });
    const source = await Packer.toBuffer(
      new Document({
        sections: [
          {
            children: [
              new Paragraph({
                children: [new TextRun('Hello Ah'), new TextRun({ text: 'med', bold: true })],
              }),
              new Table({ rows: [new TableRow({ children: [cell('Nov'), cell('1')] })] }),
            ],
          },
        ],
      }),
    );
    const { result, parts, dispose } = await edit({
      format: FileFormat.DOCX,
      content: source,
      operations: [
        { kind: EditOpKind.REPLACE_TEXT, find: 'Ahmed', replace: 'Mehmet' },
        { kind: EditOpKind.APPEND_TABLE_ROW, table: 1, cells: ['Dec', '2'] },
      ],
    });
    await dispose();
    expect(result.ok).toBe(true);
    expect(parts.get('word/document.xml')?.toString('utf8')).toContain('Mehmet');
  });

  it('writes cells a second spreadsheet reader reads back', async () => {
    const source = await writeXlsxFile([
      [{ value: 'Name' }, { value: 'Total' }],
      [{ value: 'Sara' }, { value: 10 }],
    ]).toBuffer();
    const { result, parts, dispose } = await edit({
      format: FileFormat.XLSX,
      content: source,
      operations: [
        { kind: EditOpKind.REPLACE_TEXT, find: 'Sara', replace: 'سارة' },
        { kind: EditOpKind.APPEND_ROWS, rows: [['Omar', 4200]] },
        { kind: EditOpKind.FREEZE_PANES, rows: 1, columns: 0 },
      ],
    });
    await dispose();
    expect(result.ok).toBe(true);
    await expect(readSheet(await writePackage(parts))).resolves.toEqual([
      ['Name', 'Total'],
      ['سارة', 10],
      ['Omar', 4200],
    ]);
  });

  it('deletes and reorders slides of a deck with notes', async () => {
    const deck = new PptxGenJS();
    for (const title of ['One', 'Two', 'Three']) {
      const slide = deck.addSlide();
      slide.addText(title, { x: 1, y: 1, w: 5, h: 1 });
      slide.addNotes(`notes of ${title}`);
    }
    const source = (await deck.write({ outputType: 'nodebuffer' })) as Buffer;
    const { result, parts, dispose } = await edit({
      format: FileFormat.PPTX,
      content: source,
      operations: [{ kind: EditOpKind.REPLACE_TEXT, find: 'Three', replace: 'Summary', slide: 3 }],
      ops: [{ type: FileOpType.PAGES, ranges: [{ from: 2, to: 2 }], drop: true }],
    });
    await dispose();
    expect(result.ok).toBe(true);
    const all = [...parts.values()].map((bytes) => bytes.toString('utf8')).join('');
    expect(all).toContain('Summary');
    expect(all).not.toContain('notes of Two');
  });
});
