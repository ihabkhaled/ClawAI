import { readFile } from 'node:fs/promises';

import { FileEngineId, FileFormat, type FileJobResult, type FileOp } from '@claw/shared-types';

import { testJob } from '../../../core/testing/job.fixture';
import { officeEditEngine } from '../office-edit.engine';
import type { OfficePackage } from '../types/office-edit.types';
import { readPackage, writePackage } from '../utilities/package.utility';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export function rels(...entries: [string, string, string, string?][]): string {
  const body = entries
    .map(
      ([id, type, target, mode]) =>
        `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`,
    )
    .join('');
  return `${HEAD}<Relationships xmlns="${PR}">${body}</Relationships>`;
}

function types(...parts: string[]): string {
  const overrides = parts.map((part) => `<Override PartName="/${part}" ContentType="x/y"/>`);
  return `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>${overrides.join('')}</Types>`;
}

export const run = (text: string, bold = false): string =>
  `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;

export function docx(body: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    '[Content_Types].xml': types('word/document.xml'),
    '_rels/.rels': rels(['rId1', 'officeDocument', 'word/document.xml']),
    'word/document.xml': `${HEAD}<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`,
    ...extra,
  };
}

export function xlsx(rows: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    '[Content_Types].xml': types('xl/workbook.xml', 'xl/calcChain.xml'),
    '_rels/.rels': rels(['rId1', 'officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${S}" xmlns:r="${R}"><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/></sheets><calcPr/></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
      ['rId2', 'calcChain', 'calcChain.xml'],
    ),
    'xl/calcChain.xml': `${HEAD}<calcChain xmlns="${S}"/>`,
    'xl/worksheets/sheet1.xml': `${HEAD}<worksheet xmlns="${S}"><dimension ref="A1:B2"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetData>${rows}</sheetData></worksheet>`,
    ...extra,
  };
}

export function pptx(titles: readonly string[]): Record<string, string> {
  const slides = titles.map((_, index) => `ppt/slides/slide${String(index + 1)}.xml`);
  const parts: Record<string, string> = {
    '[Content_Types].xml': types('ppt/presentation.xml', ...slides),
    '_rels/.rels': rels(['rId1', 'officeDocument', 'ppt/presentation.xml']),
    'ppt/presentation.xml': `${HEAD}<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst>${titles
      .map((_, i) => `<p:sldId id="${String(256 + i)}" r:id="rId${String(i + 1)}"/>`)
      .join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(
      ...slides.map((part, i): [string, string, string] => [
        `rId${String(i + 1)}`,
        'slide',
        part.slice(4),
      ]),
    ),
  };
  for (const [index, title] of titles.entries()) {
    // oxlint-disable-next-line security/detect-object-injection -- index of this fixture's own list
    parts[slides[index] as string] =
      `${HEAD}<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:txBody><a:p><a:r><a:rPr b="1"/><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sld>`;
  }
  return parts;
}

export async function zipOf(parts: Record<string, string>): Promise<Buffer> {
  return writePackage(
    new Map(Object.entries(parts).map(([name, text]) => [name, Buffer.from(text, 'utf8')])),
  );
}

export async function edit(options: {
  format: FileFormat;
  content: Buffer;
  operations?: readonly object[];
  plan?: string;
  ops?: readonly FileOp[];
}): Promise<{ result: FileJobResult; parts: OfficePackage; dispose: () => Promise<void> }> {
  const plan =
    options.plan ?? (options.operations && JSON.stringify({ operations: options.operations }));
  const { job, dispose } = await testJob({
    engine: FileEngineId.OFFICE_EDIT,
    inputs: [
      { format: options.format, content: options.content },
      ...(plan === undefined ? [] : [{ format: FileFormat.JSON, content: plan }]),
    ],
    outputFormat: options.format,
    ...(options.ops && { ops: options.ops }),
  });
  const result = await officeEditEngine.run(job);
  let parts: OfficePackage = new Map();
  if (result.ok) {
    // oxlint-disable-next-line security/detect-non-literal-fs-filename -- the engine's own output
    const bytes = await readFile(result.outputs[0].path);
    parts = await readPackage(bytes, { maxEntries: 1000, maxInflatedBytes: 10_000_000 });
  }
  return { result, parts, dispose };
}

/** The words of a part without its tags. */
export const wordsOf = (xml: string): string =>
  xml
    .split('<')
    .map((piece) => piece.slice(piece.indexOf('>') + 1))
    .join('');
