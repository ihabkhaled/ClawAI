import type { DataSettingValues, Table } from '../data/data.types';
import { cellText } from '../data/utilities/cell.utility';
import { treeToTables } from '../data/utilities/tree.utility';
import { compareLines } from './compare-lines.utility';
import { compareTables } from './compare-tables.utility';
import { canonical, compareTrees } from './compare-trees.utility';
import { SourceKind } from './compare.enum';
import { assertWithin } from './compare.error';
import type { CompareSettingValues, Comparison, Source, TextLine } from './compare.types';
import { normalise } from './read-source.utility';

function asLines(source: Source): TextLine[] {
  if (source.kind === SourceKind.LINES) {
    return source.lines;
  }
  const texts =
    source.kind === SourceKind.TABLES
      ? source.tables.flatMap((table) => [
          table.columns.join(' '),
          ...table.rows.map((row) => row.map(cellText).join(' ')),
        ])
      : [canonical(source.tree, false)];
  return normalise(texts.map((text, index) => ({ text, line: index + 1 })));
}

function asTables(source: Source, values: DataSettingValues): Table[] | null {
  if (source.kind === SourceKind.TABLES) {
    return source.tables;
  }
  return source.kind === SourceKind.TREE
    ? treeToTables(source.tree, new Set(), { values, maxEntries: 0 })
    : null;
}

/** Trees by path, tables by row and column, everything else line by line. */
function body(
  first: Source,
  second: Source,
  values: CompareSettingValues,
  maxReportChars: number,
): Comparison {
  const { maxDifferences } = values;
  if (first.kind === SourceKind.TREE && second.kind === SourceKind.TREE) {
    const loose = first.stringsOnly || second.stringsOnly;
    return compareTrees(first.tree, second.tree, loose, maxDifferences);
  }
  const a = asTables(first, values.data);
  const b = asTables(second, values.data);
  if (a !== null && b !== null) {
    return compareTables(a, b, { maxDifferences, maxReportChars });
  }
  const differences = compareLines(asLines(first), asLines(second), maxDifferences);
  return { differences, notes: [] };
}

export function compareSources(
  first: Source,
  second: Source,
  values: CompareSettingValues,
  maxReportChars: number,
): Comparison {
  const result = body(first, second, values, maxReportChars);
  assertWithin('differences', result.differences.length, values.maxDifferences);
  return {
    differences: result.differences,
    notes: [...new Set([...first.notes, ...second.notes, ...result.notes])],
  };
}
