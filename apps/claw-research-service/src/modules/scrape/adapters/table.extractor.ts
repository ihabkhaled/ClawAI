import { Injectable } from '@nestjs/common';

import {
  elementBlocks,
  removeBlocks,
  stripTags,
} from '../../../common/utilities/html-scan.utility';
import {
  SCRAPE_SCRIPT_STYLE_CLOSERS,
  SCRAPE_SCRIPT_STYLE_OPENER_RE,
  SCRAPE_TABLE_CELL_CLOSERS,
  SCRAPE_TABLE_CELL_OPENER_RE,
  SCRAPE_TABLE_CLOSERS,
  SCRAPE_TABLE_MAX_ROWS,
  SCRAPE_TABLE_MAX_TABLES,
  SCRAPE_TABLE_OPENER_RE,
  SCRAPE_TABLE_ROW_CLOSERS,
  SCRAPE_TABLE_ROW_OPENER_RE,
  SCRAPE_TEXT_MAX_CHARS,
  SCRAPE_WS_RE,
} from '../constants/scrape-patterns.constants';
import { ExtractionProfile } from '../enums/extraction-profile.enum';
import { decodeEntitiesAndStrip } from '../utilities/scrape-text.utility';
import type { ScrapeAdapter } from './scrape-adapter.interface';
import type { ScrapeInput, ScrapeOutput } from '../types/scrape.types';

type Row = { cells: string[]; isHeader: boolean };
type ParsedTable = { headers: string[]; rows: string[][] };

@Injectable()
export class TableExtractor implements ScrapeAdapter {
  readonly profileName = 'table';

  extract(input: ScrapeInput): ScrapeOutput {
    const warnings: string[] = [];
    const denoised = removeBlocks(
      input.html,
      SCRAPE_SCRIPT_STYLE_OPENER_RE,
      SCRAPE_SCRIPT_STYLE_CLOSERS,
      ' ',
    );
    const tables = parseTables(denoised);
    const text = stripTags(denoised, ' ').replaceAll(SCRAPE_WS_RE, ' ').trim();

    const truncated = text.length > SCRAPE_TEXT_MAX_CHARS;
    if (truncated) {
      warnings.push('text_truncated');
    }

    return {
      profile: ExtractionProfile.TABLE,
      title: null,
      text: truncated ? text.slice(0, SCRAPE_TEXT_MAX_CHARS) : text,
      structured: { tables },
      warnings,
    };
  }
}

function parseTables(html: string): ParsedTable[] {
  return elementBlocks(
    html,
    SCRAPE_TABLE_OPENER_RE,
    SCRAPE_TABLE_CLOSERS,
    SCRAPE_TABLE_MAX_TABLES,
  ).map((table) => parseTableBody(html.slice(table.start, table.end)));
}

function parseTableBody(tableHtml: string): ParsedTable {
  const rows: Row[] = elementBlocks(
    tableHtml,
    SCRAPE_TABLE_ROW_OPENER_RE,
    SCRAPE_TABLE_ROW_CLOSERS,
    SCRAPE_TABLE_MAX_ROWS,
  ).map((row) => parseRow(tableHtml.slice(row.start, row.end)));

  const firstHeaderRow = rows.find((r) => r.isHeader);
  const headers = firstHeaderRow?.cells ?? [];
  const body = rows.filter((r) => r !== firstHeaderRow).map((r) => r.cells);
  return { headers, rows: body };
}

function parseRow(rowHtml: string): Row {
  const blocks = elementBlocks(rowHtml, SCRAPE_TABLE_CELL_OPENER_RE, SCRAPE_TABLE_CELL_CLOSERS);
  const cells = blocks.map((cell) => decodeEntitiesAndStrip(cell.inner));
  const isHeader =
    blocks.some((cell) => cell.name === 'th') && !blocks.some((cell) => cell.name === 'td');
  return { cells, isHeader };
}
