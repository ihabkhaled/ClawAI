import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Every limit and switch of rendering a written answer into a file (rules/76). */
const GROUP = 'Created files';

function int(
  key: string,
  unit: string,
  [value, min, max]: readonly [number, number, number],
  description: string,
): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key,
    type: SettingType.Int,
    default: value,
    min,
    max,
    unit,
    description,
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

function flag(key: string, description: string): SettingDefinition<SettingType.Bool> {
  return defineSetting({
    key,
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description,
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  });
}

export const fileRenderSettings = defineRegistry('filerender', {
  zipMaxFiles: int('filerender.zipMaxFiles', 'files', [50, 1, 500], 'Files one ZIP may hold.'),
  zipMaxEntryBytes: int(
    'filerender.zipMaxEntryBytes',
    'bytes',
    [4_194_304, 1024, 33_554_432],
    'Largest single file inside a created ZIP, before compression.',
  ),
  zipMaxTotalBytes: int(
    'filerender.zipMaxTotalBytes',
    'bytes',
    [12_582_912, 1024, 67_108_864],
    'Largest total content of a created ZIP, before compression.',
  ),
  zipMaxPathChars: int(
    'filerender.zipMaxPathChars',
    'characters',
    [160, 16, 255],
    'Longest path kept inside a ZIP; a longer one gets a numbered name.',
  ),
  xlsxMaxSheets: int(
    'filerender.xlsxMaxSheets',
    'sheets',
    [50, 1, 200],
    'Sheets one workbook may hold.',
  ),
  deckMaxSlides: int(
    'filerender.deckMaxSlides',
    'slides',
    [60, 1, 300],
    'Slides one deck may hold.',
  ),
  deckMaxLinesPerSlide: int(
    'filerender.deckMaxLinesPerSlide',
    'lines',
    [9, 1, 20],
    'Paragraphs on a slide before it continues on the next.',
  ),
  deckMaxCharsPerSlide: int(
    'filerender.deckMaxCharsPerSlide',
    'characters',
    [600, 100, 3000],
    'Characters of body text on a slide before it continues on the next.',
  ),
  deckMaxTableRowsPerSlide: int(
    'filerender.deckMaxTableRowsPerSlide',
    'rows',
    [12, 1, 30],
    'Table rows on a slide; a longer table continues, with its header repeated.',
  ),
  deckMaxCodeLinesPerSlide: int(
    'filerender.deckMaxCodeLinesPerSlide',
    'lines',
    [20, 5, 60],
    'Code lines on a slide before it continues on the next.',
  ),
  pdfTimeoutMs: int(
    'filerender.pdfTimeoutMs',
    'milliseconds',
    [120_000, 1000, 300_000],
    'Making one PDF is stopped after this long.',
  ),
  pdfHeapMb: int(
    'filerender.pdfHeapMb',
    'megabytes',
    [512, 128, 2048],
    'JavaScript heap of the process that makes one PDF.',
  ),
  pdfMaxProcessMb: int(
    'filerender.pdfMaxProcessMb',
    'megabytes',
    [1536, 256, 4096],
    'All memory of the process that makes one PDF; it is stopped above this.',
  ),
  csvBomEnabled: flag(
    'filerender.csvBomEnabled',
    'Mark CSV files that hold non-English text as UTF-8, so Excel reads them correctly.',
  ),
  refuseTruncatedEnabled: flag(
    'filerender.refuseTruncatedEnabled',
    'Fail a file whose text was cut off, instead of saving the half answer.',
  ),
});
