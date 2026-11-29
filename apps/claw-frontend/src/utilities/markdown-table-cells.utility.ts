import {
  MARKDOWN_DELIMITER_CELL,
  MARKDOWN_LEFTOVER_QUOTES,
} from '@/constants/markdown-table.constants';

/**
 * The positions of the pipes that separate cells, from `start`. `\|` and `\\` are escapes, and a
 * pipe inside backticks still separates (GFM). One pass, stops after `max` separators.
 */
function separatorsOf(text: string, start: number, max: number): number[] {
  const found: number[] = [];
  let index = start;
  while (index < text.length && found.length < max) {
    const char = text[index];
    if (char === '\\' && (text[index + 1] === '\\' || text[index + 1] === '|')) {
      index += 2;
      continue;
    }
    if (char === '|') {
      found.push(index);
    }
    index += 1;
  }
  return found;
}

/** The cell texts of one table line (its prefix already removed), outer pipes dropped. */
export function splitTableCells(content: string): string[] {
  const text = content.trim();
  const start = text.startsWith('|') ? 1 : 0;
  const separators = separatorsOf(text, start, Number.POSITIVE_INFINITY);
  const cells: string[] = [];
  let from = start;
  for (const at of separators) {
    cells.push(text.slice(from, at));
    from = at + 1;
  }
  if (from < text.length) {
    cells.push(text.slice(from));
  }
  return cells;
}

export function countTableCells(content: string): number {
  return splitTableCells(content).length;
}

/** `line` cut after its `columns`-th cell; a line with fewer cells comes back whole. */
export function truncateTableRow(line: string, contentStart: number, columns: number): string {
  const start = line[contentStart] === '|' ? contentStart + 1 : contentStart;
  const last = separatorsOf(line, start, columns)[columns - 1];
  return last === undefined ? line : line.slice(0, last + 1);
}

/**
 * How many columns the line under a table header declares, or 0 when it is not such a line: every
 * cell is dashes with optional colons, and the line has at least one pipe or colon.
 */
export function countDelimiterCells(content: string): number {
  const text = content.replace(MARKDOWN_LEFTOVER_QUOTES, '').trimEnd();
  if (!text.includes('-') || (!text.includes('|') && !text.includes(':'))) {
    return 0;
  }
  const cells = splitTableCells(text);
  return cells.every((cell) => MARKDOWN_DELIMITER_CELL.test(cell)) ? cells.length : 0;
}
