import { FileLossNote } from '@claw/shared-types';

import { CONTROL_CHARS } from '../data.constants';
import type { Cell, DataDocument, Table, TreeValue, WrittenDocument } from '../data.types';
import { cellText, uniqueNames } from '../utilities/cell.utility';
import { isRecord } from '../utilities/tree.utility';

export function escapeXml(text: string): string {
  return text
    .replaceAll(CONTROL_CHARS, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;');
}

/** A header or key as an XML name; a changed one is reported. */
function xmlName(name: string, notes: Set<FileLossNote>): string {
  const cleaned = name.replaceAll(/[^\p{L}\p{M}\p{N}._-]/gu, '_');
  const valid = /^[\p{L}_]/u.test(cleaned) && !/^xml/i.test(cleaned) ? cleaned : `_${cleaned}`;
  if (valid !== name) {
    notes.add(FileLossNote.FORMATTING);
  }
  return valid;
}

/** Attributes (`@id`) and text (`#text`) of a table that came from XML go back to what they were. */
function cellName(column: string, notes: Set<FileLossNote>): string {
  if (column === '#text') {
    return column;
  }
  return column.startsWith('@') ? `@${xmlName(column.slice(1), notes)}` : xmlName(column, notes);
}

function element(name: string, value: TreeValue, notes: Set<FileLossNote>): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => element(name, Array.isArray(item) ? { item } : item, notes))
      .join('');
  }
  const tag = xmlName(name, notes);
  if (!isRecord(value)) {
    return value === null ? `<${tag}/>` : `<${tag}>${escapeXml(cellText(value))}</${tag}>`;
  }
  return recordElement(tag, Object.entries(value), notes);
}

function recordElement(
  tag: string,
  entries: readonly (readonly [string, TreeValue])[],
  notes: Set<FileLossNote>,
): string {
  let attributes = '';
  let body = '';
  for (const [key, item] of entries) {
    if (key.startsWith('@') && !isRecord(item) && !Array.isArray(item)) {
      attributes += ` ${xmlName(key.slice(1), notes)}="${escapeXml(cellText(item))}"`;
    } else {
      body += key === '#text' ? escapeXml(cellText(item as Cell)) : element(key, item, notes);
    }
  }
  return `<${tag}${attributes}>${body}</${tag}>`;
}

function tableElement(tag: string, table: Table, notes: Set<FileLossNote>): string {
  // Two headers XML spells alike (`Unit Price`, `Unit_Price`) must not become one repeated element.
  const names = uniqueNames(
    table.columns.map((column) => cellName(column, notes)),
    'column',
  );
  const rows = table.rows.map((row) => {
    const entries = names.map((name, at): [string, TreeValue] => [name, row.at(at) ?? null]);
    return recordElement('row', entries, notes);
  });
  return `<${tag}>${rows.join('')}</${tag}>`;
}

/** One table is `rows`; several sit in `workbook`, each under its own name. */
function tablesElement(tables: readonly Table[], notes: Set<FileLossNote>): string {
  const [first] = tables;
  if (tables.length === 1 && first !== undefined) {
    return tableElement('rows', first, notes);
  }
  const names = uniqueNames(
    tables.map((table) => table.name),
    'table',
  );
  const bodies = tables.map((table, index) =>
    tableElement(xmlName(names.at(index) ?? '', notes), table, notes),
  );
  return `<workbook>${bodies.join('')}</workbook>`;
}

/** A document with one root keeps it; anything else is wrapped in `root`. */
function treeElement(tree: TreeValue, notes: Set<FileLossNote>): string {
  const entries: [string, TreeValue][] = isRecord(tree) ? Object.entries(tree) : [];
  const [single] = entries;
  if (entries.length === 1 && single !== undefined && !Array.isArray(single[1])) {
    return element(single[0], single[1], notes);
  }
  return element('root', Array.isArray(tree) ? { item: tree } : tree, notes);
}

export function writeXml(document: DataDocument): Promise<WrittenDocument> {
  const notes = new Set<FileLossNote>();
  const { content } = document;
  const root =
    'tables' in content ? tablesElement(content.tables, notes) : treeElement(content.tree, notes);
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${root}\n`;
  return Promise.resolve({ bytes: Buffer.from(text, 'utf8'), notes: [...notes] });
}
