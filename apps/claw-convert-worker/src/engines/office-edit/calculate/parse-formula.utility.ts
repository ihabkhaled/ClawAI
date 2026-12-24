import {
  FORMULA_MAX_CHARS,
  XLSX_MAX_COLUMNS,
  XLSX_MAX_ROWS,
} from '../constants/office-edit.constants';
import { columnNumber } from '../utilities/references.utility';
import {
  FORMULA_TOKEN,
  MAX_NESTING,
  OPERATOR_LEVELS,
  VOLATILE_FUNCTIONS,
} from './calculate.constants';
import { type CellError, NodeKind } from './calculate.enum';
import type {
  AreaNode,
  Corner,
  FormulaNode,
  FormulaToken,
  ParsedFormula,
  TokenType,
} from './calculate.types';
import { FormulaError } from './operands';

/** `$B$2`, `$B` or `2`; what is missing is filled in by `areaNode`. */
function cornerOf(text: string): Corner {
  const [, columnMark = '', letters = '', rowMark = '', digits = ''] =
    /^(\$?)([A-Z]*)(\$?)(\d*)$/u.exec(text) ?? [];
  // In `$2` the mark belongs to the row.
  const isRowFixed = rowMark !== '' || (letters === '' && columnMark !== '');
  return {
    column: columnNumber(letters),
    row: Number(digits),
    isColumnFixed: columnMark !== '' && letters !== '',
    isRowFixed,
  };
}

/** One reference; whole columns and rows reach to the edge of the sheet. null outside of it. */
function areaNode(text: string, sheet: string | null): AreaNode | null {
  const [from, to = from] = text
    .toUpperCase()
    .split(':')
    .map((corner) => cornerOf(corner));
  if (from === undefined || to === undefined) {
    return null;
  }
  if (from.row === 0) {
    Object.assign(from, { row: 1, isRowFixed: true });
    Object.assign(to, { row: XLSX_MAX_ROWS, isRowFixed: true });
  }
  if (from.column === 0) {
    Object.assign(from, { column: 1, isColumnFixed: true });
    Object.assign(to, { column: XLSX_MAX_COLUMNS, isColumnFixed: true });
  }
  const isInside = [from, to].every(
    ({ column, row }) =>
      column >= 1 && column <= XLSX_MAX_COLUMNS && row >= 1 && row <= XLSX_MAX_ROWS,
  );
  return isInside ? { kind: NodeKind.AREA, sheet, from, to } : null;
}

function tokenOf(groups: ReadonlyMap<string, string | undefined>): FormulaToken | null {
  const sheet = groups.get('quoted')?.replaceAll("''", "'") ?? groups.get('plain');
  const place = groups.get('area');
  if (place !== undefined) {
    // `[1]Sales` is another workbook, `Jan:Dec` a run of sheets.
    const isStrange = sheet !== undefined && /[[\]:]/u.test(sheet);
    const area = isStrange ? null : areaNode(place, sheet?.toLowerCase() ?? null);
    return area && { type: 'area', text: place, area };
  }
  const types: TokenType[] = ['text', 'error', 'number', 'call', 'name', 'operator'];
  const type = types.find((name) => groups.get(name) !== undefined);
  return type === undefined ? null : { type, text: groups.get(type) ?? '' };
}

/** The parts of a formula, spaces left out; null when there is something in it we do not know. */
function tokensOf(text: string): FormulaToken[] | null {
  const tokens: FormulaToken[] = [];
  let end = 0;
  for (const match of text.matchAll(FORMULA_TOKEN)) {
    end = match.index + match[0].length;
    if (match.groups?.['space'] === undefined) {
      const part = tokenOf(new Map(Object.entries(match.groups ?? {})));
      if (part === null) {
        return null;
      }
      tokens.push(part);
    }
  }
  return end === text.length ? tokens : null;
}

function sizeOf(node: FormulaNode | undefined): string {
  return node?.kind === NodeKind.AREA
    ? `${String(node.to.column - node.from.column)} ${String(node.to.row - node.from.row)}`
    : '';
}

/** SUMIF(A1:A9,"tea",B1) adds up B1:B9. */
function isUnevenCall(name: string, args: readonly FormulaNode[]): boolean {
  return (
    ['SUMIF', 'AVERAGEIF'].includes(name) && args.length > 2 && sizeOf(args[0]) !== sizeOf(args[2])
  );
}

/** Reads the parts from left to right. Every step answers null when they make no sense. */
class FormulaReader {
  readonly areas: AreaNode[] = [];
  readonly names: string[] = [];
  readonly calls = new Set<string>();
  isUneven = false;
  private at = 0;
  private depth = 0;

  constructor(private readonly tokens: readonly FormulaToken[]) {}

  whole(): FormulaNode | null {
    const root = this.expression();
    return this.at === this.tokens.length ? root : null;
  }

  private isNext(...operators: string[]): boolean {
    const next = this.tokens.at(this.at);
    const isOperator = this.at < this.tokens.length && next?.type === 'operator';
    return isOperator && operators.includes(next.text);
  }

  private take(operator: string): boolean {
    const isTaken = this.isNext(operator);
    this.at += isTaken ? 1 : 0;
    return isTaken;
  }

  private expression(level = 0): FormulaNode | null {
    const operators = OPERATOR_LEVELS.at(level);
    if (level === OPERATOR_LEVELS.length || operators === undefined) {
      return this.signed();
    }
    const first = this.expression(level + 1);
    if (first === null || !this.isNext(...operators)) {
      return first;
    }
    const rest: { operator: string; node: FormulaNode }[] = [];
    while (this.isNext(...operators)) {
      const operator = this.tokens.at(this.at)?.text ?? '';
      this.at += 1;
      const node = this.expression(level + 1);
      if (node === null) {
        return null;
      }
      rest.push({ operator, node });
    }
    return { kind: NodeKind.CHAIN, first, rest };
  }

  private signed(): FormulaNode | null {
    let minuses = 0;
    while (this.isNext('+', '-')) {
      minuses += this.take('-') ? 1 : 0;
      this.take('+');
    }
    let node = this.operand();
    for (let count = 0; node !== null && this.take('%'); count += 1) {
      node = count < MAX_NESTING ? { kind: NodeKind.PERCENT, node } : null;
    }
    // A plus does nothing, not even turn a text into a number.
    return node !== null && minuses > 0 ? { kind: NodeKind.SIGN, minuses, node } : node;
  }

  private operand(): FormulaNode | null {
    const token = this.tokens.at(this.at);
    if (this.at >= this.tokens.length || token === undefined) {
      return null;
    }
    this.at += 1;
    switch (token.type) {
      case 'text': {
        return { kind: NodeKind.VALUE, value: token.text.replaceAll('""', '"') };
      }
      case 'number': {
        return { kind: NodeKind.VALUE, value: Number(token.text) };
      }
      case 'error': {
        const code = token.text.toUpperCase() as CellError;
        return { kind: NodeKind.VALUE, value: new FormulaError(code) };
      }
      case 'area': {
        this.areas.push(...(token.area ? [token.area] : []));
        return token.area ?? null;
      }
      case 'name': {
        return this.named(token.text);
      }
      case 'call': {
        return this.nested(() => this.call(token.text));
      }
      case 'operator': {
        return token.text === '(' ? this.nested(() => this.group()) : null;
      }
    }
  }

  private nested(read: () => FormulaNode | null): FormulaNode | null {
    this.depth += 1;
    const node = this.depth > MAX_NESTING ? null : read();
    this.depth -= 1;
    return node;
  }

  private named(text: string): FormulaNode {
    if (/^(?:TRUE|FALSE)$/iu.test(text)) {
      return { kind: NodeKind.VALUE, value: text.toUpperCase() === 'TRUE' };
    }
    this.names.push(text.toLowerCase());
    return { kind: NodeKind.NAME, name: text.toLowerCase() };
  }

  private group(): FormulaNode | null {
    const node = this.expression();
    return node !== null && this.take(')') ? { kind: NodeKind.GROUP, node } : null;
  }

  private call(text: string): FormulaNode | null {
    // Newer functions carry a mark that no user ever sees.
    const name = text.toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/u, '');
    this.calls.add(name);
    const args: FormulaNode[] = [];
    if (this.take(')')) {
      // LibreOffice writes TRUE() for TRUE.
      return /^(?:TRUE|FALSE)$/u.test(name)
        ? { kind: NodeKind.VALUE, value: name === 'TRUE' }
        : { kind: NodeKind.CALL, name, args };
    }
    for (;;) {
      const argument = this.isNext(',', ')') ? { kind: NodeKind.MISSING } : this.expression();
      if (argument === null) {
        return null;
      }
      args.push(argument as FormulaNode);
      if (this.take(')')) {
        this.isUneven ||= isUnevenCall(name, args);
        return { kind: NodeKind.CALL, name, args };
      }
      if (!this.take(',')) {
        return null;
      }
    }
  }
}

function isOutside(name: string): boolean {
  return VOLATILE_FUNCTIONS.has(name) || name.startsWith('_XL');
}

/**
 * A stored formula, read the way Excel reads it. null for what this reader does not know: tables, other
 * workbooks, lists in braces, crossings of ranges, or a text that is no formula.
 */
export function parseFormula(source: string): ParsedFormula | null {
  const text = source.trim().replace(/^=/u, '');
  if (text === '' || text.length > FORMULA_MAX_CHARS) {
    return null;
  }
  const reader = new FormulaReader(tokensOf(text) ?? []);
  const root = reader.whole();
  if (root === null) {
    return null;
  }
  const { areas, names, calls, isUneven } = reader;
  return { root, areas, names, isUneven, isVolatile: [...calls].some((name) => isOutside(name)) };
}
