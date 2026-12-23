import type { Cell, DataDocument, Table, WrittenDocument } from '../data.types';
import { RawNumber } from '../raw-number';
import { cellText } from '../utilities/cell.utility';

function identifier(name: string): string {
  return `"${name.replaceAll('\u0000', '').replaceAll('"', '""')}"`;
}

function literal(cell: Cell): string {
  if (cell === null) {
    return 'NULL';
  }
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? String(cell) : 'NULL';
  }
  // Linear: each optional group starts with its own literal.
  // eslint-disable-next-line security/detect-unsafe-regex
  if (cell instanceof RawNumber && /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(cell.text)) {
    return cell.text;
  }
  if (typeof cell === 'boolean') {
    return cell ? 'TRUE' : 'FALSE';
  }
  return `'${cellText(cell).replaceAll('\u0000', '').replaceAll("'", "''")}'`;
}

function columnType(table: Table, column: number): string {
  const cells = table.rows.map((row) => row.at(column) ?? null).filter((cell) => cell !== null);
  if (cells.length === 0) {
    return 'TEXT';
  }
  if (cells.every((cell) => typeof cell === 'boolean')) {
    return 'BOOLEAN';
  }
  const numeric = cells.every((cell) => typeof cell === 'number' || cell instanceof RawNumber);
  return numeric ? 'NUMERIC' : 'TEXT';
}

function statements(table: Table): string {
  const name = identifier(table.name);
  const columns = table.columns.map(
    (column, index) => `${identifier(column)} ${columnType(table, index)}`,
  );
  const inserts = table.rows.map(
    (row) => `INSERT INTO ${name} VALUES (${row.map((cell) => literal(cell)).join(', ')});`,
  );
  return [`CREATE TABLE ${name} (${columns.join(', ')});`, ...inserts, ''].join('\n');
}

/** Standard SQL (PostgreSQL, SQLite): quoted identifiers and literals, never executed here. */
export function writeSql(document: DataDocument): Promise<WrittenDocument> {
  const tables = 'tables' in document.content ? document.content.tables : [];
  const text = tables.map((table) => statements(table)).join('\n');
  return Promise.resolve({ bytes: Buffer.from(text, 'utf8'), notes: [] });
}
