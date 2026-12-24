import { CONTROL_CHARS, ODS_MIMETYPE } from '../data.constants';
import type { Cell, DataDocument, Table, WrittenDocument } from '../data.types';
import { RawNumber } from '../raw-number';
import { cellText, exactNumber } from '../utilities/cell.utility';
import { sheetNames } from '../utilities/sheet-name.utility';
import { columnWidths } from '../utilities/sheet-look.utility';
import { writeZip } from '../utilities/zip.utility';
import { odsStyles, styleOf, tableStyleOf, widthStyleOf } from './ods-styles';
import { escapeXml } from './xml.writer';

/** Spaces and tabs need their own elements, or a reader collapses them. */
function paragraphs(text: string): string {
  return text
    .replaceAll(CONTROL_CHARS, '')
    .split(/\r?\n/)
    .map((line) => {
      const body = escapeXml(line)
        .replaceAll(/^ +| {2,}| +$/g, (run) => `<text:s text:c="${String(run.length)}"/>`)
        .replaceAll('\t', '<text:tab/>');
      return `<text:p>${body}</text:p>`;
    })
    .join('');
}

function odsCell(cell: Cell, look = styleOf(cell)): string {
  if (cell === null || cell === '') {
    return '<table:table-cell/>';
  }
  const text = cellText(cell);
  let type = 'office:value-type="string"';
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    type = `office:value-type="float" office:value="${text}"`;
  } else if (cell instanceof RawNumber && exactNumber(cell) !== null) {
    type = `office:value-type="float" office:value="${text}"`;
  } else if (typeof cell === 'boolean') {
    type = `office:value-type="boolean" office:boolean-value="${String(cell)}"`;
  } else if (cell instanceof Date && /^\d\d:/.test(text)) {
    const [hours = '', minutes = '', seconds = ''] = text.split(':');
    type = `office:value-type="time" office:time-value="PT${hours}H${minutes}M${seconds}S"`;
  } else if (cell instanceof Date) {
    type = `office:value-type="date" office:date-value="${text}"`;
  }
  const style = look === null ? '' : `table:style-name="${look}" `;
  return `<table:table-cell ${style}${type}>${paragraphs(text)}</table:table-cell>`;
}

function odsTable(table: Table, name: string): string {
  const row = (cells: string[]): string => `<table:table-row>${cells.join('')}</table:table-row>`;
  const header = row(table.columns.map((column) => odsCell(column, 'header')));
  const rows = table.rows.map((cells) => row(cells.map((cell) => odsCell(cell))));
  const columns = columnWidths(table).map(
    (width) => `<table:table-column table:style-name="${widthStyleOf(width)}"/>`,
  );
  return `<table:table table:name="${escapeXml(name)}" table:style-name="${tableStyleOf(table)}">${columns.join('')}${header}${rows.join('')}</table:table>`;
}

export async function writeOds(document: DataDocument): Promise<WrittenDocument> {
  const tables = 'tables' in document.content ? document.content.tables : [];
  const names = sheetNames(tables.map((table) => table.name));
  const body = tables.map((table, index) => odsTable(table, names.at(index) ?? '')).join('');
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.3"><office:automatic-styles>${odsStyles(tables)}</office:automatic-styles><office:body><office:spreadsheet>${body}</office:spreadsheet></office:body></office:document-content>`;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:media-type="${ODS_MIMETYPE}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
  const bytes = await writeZip(
    [
      { name: 'mimetype', bytes: Buffer.from(ODS_MIMETYPE) },
      { name: 'content.xml', bytes: Buffer.from(content, 'utf8') },
      { name: 'META-INF/manifest.xml', bytes: Buffer.from(manifest, 'utf8') },
    ],
    new Set(['mimetype']),
  );
  return { bytes, notes: [] };
}
