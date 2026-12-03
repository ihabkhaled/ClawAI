import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../table';

/**
 * Production, 2026-12-03: in Arabic the table headers stayed left aligned while their cells aligned
 * right, because the shared header used `text-left`. Every table must use logical classes so it
 * mirrors with `dir`. The browser half is `tests/e2e/topbar-title-table-rtl.spec.ts`.
 */
const SOURCE_ROOT = join(process.cwd(), 'src');

const TABLE_MARKUP = /<(?:table|thead|tbody|tfoot|tr|th|td|Table[A-Za-z]*)[\s>/]/;

const PHYSICAL_CLASS =
  /(?<![\w-])(?:text-left|text-right|pl-[\d[]|pr-[\d[]|ml-[\d[a]|mr-[\d[a]|float-left|float-right)/;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(path);
    }
    return entry.name.endsWith('.tsx') ? [path] : [];
  });
}

describe('tables follow the reading direction', () => {
  it('aligns the shared header to the start, not to the left', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>head</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>cell</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );

    const head = screen.getByRole('columnheader');
    expect(head).toHaveClass('text-start', '[&:has([role=checkbox])]:pe-0');
    expect(head.className).not.toMatch(PHYSICAL_CLASS);
    const cell = screen.getByRole('cell');
    expect(cell).toHaveClass('[&:has([role=checkbox])]:pe-0');
    expect(cell.className).not.toMatch(PHYSICAL_CLASS);
  });

  it('has no physical direction class in any file that draws a table', () => {
    const tableFiles = sourceFiles(SOURCE_ROOT).filter((path) =>
      TABLE_MARKUP.test(readFileSync(path, 'utf8')),
    );
    const offenders = tableFiles.flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          PHYSICAL_CLASS.test(line)
            ? [`${relative(SOURCE_ROOT, path).replaceAll('\\', '/')}:${String(index + 1)}`]
            : [],
        ),
    );

    expect(tableFiles.length).toBeGreaterThan(20);
    expect(offenders).toEqual([]);
  });
});
