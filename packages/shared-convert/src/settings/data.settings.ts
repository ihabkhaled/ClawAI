import { defineRegistry } from '@claw/shared-settings';

import { settingBuilders } from './setting-builders.utility';

/**
 * Limits and switches of the data engine (rules/76), under the `convert` scope. Time, file size,
 * output count and memory come with every job (FileJobLimits); these are the data-shaped ones.
 */
const MB = 1_048_576;
const { int, flag } = settingBuilders('Data and spreadsheet conversion');

export const dataEngineSettings = defineRegistry('convert', {
  enabled: flag('convert.data.enabled', 'Convert and edit data files and spreadsheets.'),
  odsEnabled: flag('convert.data.odsEnabled', 'Read and write ODS spreadsheets.'),
  parquetEnabled: flag('convert.data.parquetEnabled', 'Read and write Parquet files.'),
  sqlEnabled: flag('convert.data.sqlEnabled', 'Write SQL scripts.'),
  csvBom: flag('convert.data.csvBom', 'Start CSV and TSV files with a byte order mark for Excel.'),
  maxRows: int('convert.data.maxRows', 'rows', [200_000, 1, 1_000_000], 'Rows of one table.'),
  maxColumns: int('convert.data.maxColumns', 'columns', [500, 1, 16_000], 'Columns of one table.'),
  maxCells: int(
    'convert.data.maxCells',
    'cells',
    [1_000_000, 1, 5_000_000],
    'Cells or values held in memory by one job.',
  ),
  maxTables: int('convert.data.maxTables', 'tables', [50, 1, 500], 'Sheets or tables of one file.'),
  maxDepth: int('convert.data.maxDepth', 'levels', [64, 1, 500], 'Nesting depth of a document.'),
  maxInflatedBytes: int(
    'convert.data.maxInflatedBytes',
    'bytes',
    [100 * MB, MB, 500 * MB],
    'Uncompressed size of a spreadsheet or Parquet file.',
  ),
  maxAliasCount: int(
    'convert.data.maxAliasCount',
    'aliases',
    [100, 0, 1000],
    'YAML alias expansions allowed in one document.',
  ),
});
