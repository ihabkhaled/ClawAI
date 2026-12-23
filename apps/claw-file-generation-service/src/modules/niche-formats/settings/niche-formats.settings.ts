import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Every limit and on/off switch of the niche formats (rules/76). */
const GROUP = 'Calendar, subtitle, book and 3D files';
const MB = 1_048_576;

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

export const nicheFormatSettings = defineRegistry('niche', {
  subtitlesEnabled: flag('niche.subtitles.enabled', 'Make and convert SRT and VTT subtitles.'),
  calendarEnabled: flag('niche.calendar.enabled', 'Make ICS calendar files.'),
  contactsEnabled: flag('niche.contacts.enabled', 'Make VCF contact cards.'),
  notebookEnabled: flag('niche.notebook.enabled', 'Make IPYNB notebooks.'),
  texEnabled: flag('niche.tex.enabled', 'Make LaTeX source files.'),
  epubEnabled: flag('niche.epub.enabled', 'Make EPUB books.'),
  stlEnabled: flag('niche.stl.enabled', 'Make simple STL 3D shapes.'),
  documentsEnabled: flag('niche.documents.enabled', 'Make ODT and RTF files and read text out.'),
  maxInputBytes: int(
    'niche.maxInputBytes',
    'bytes',
    [2 * MB, 1024, 20 * MB],
    'Largest text, subtitle or content file these formats read.',
  ),
  maxDocumentBytes: int(
    'niche.maxDocumentBytes',
    'bytes',
    [15 * MB, 1024, 50 * MB],
    'Largest DOCX, ODT, RTF or EPUB read for text.',
  ),
  maxUnpackedBytes: int(
    'niche.maxUnpackedBytes',
    'bytes',
    [30 * MB, MB, 200 * MB],
    'Total unpacked size of one DOCX, ODT or EPUB.',
  ),
  maxArchiveEntries: int(
    'niche.maxArchiveEntries',
    'entries',
    [2000, 10, 10_000],
    'Parts inside one DOCX, ODT or EPUB.',
  ),
  maxOutputBytes: int(
    'niche.maxOutputBytes',
    'bytes',
    [20 * MB, 1024, 50 * MB],
    'Largest file produced.',
  ),
  buildTimeoutMs: int(
    'niche.buildTimeoutMs',
    'milliseconds',
    [30_000, 1000, 120_000],
    'Making one of these files; the worker is stopped after this long.',
  ),
  buildMemoryMb: int(
    'niche.buildMemoryMb',
    'megabytes',
    [512, 128, 2048],
    'Heap of the worker that makes one of these files.',
  ),
  maxCues: int('niche.subtitles.maxCues', 'cues', [5000, 1, 20_000], 'Subtitle cues per file.'),
  cueLineChars: int(
    'niche.subtitles.lineChars',
    'characters',
    [42, 16, 100],
    'Longest subtitle line made from a transcript.',
  ),
  cueLines: int('niche.subtitles.lines', 'lines', [2, 1, 4], 'Lines per cue from a transcript.'),
  cueMaxMs: int(
    'niche.subtitles.cueMaxMs',
    'milliseconds',
    [7000, 1000, 30_000],
    'Longest cue made from a transcript.',
  ),
  maxEvents: int('niche.calendar.maxEvents', 'events', [500, 1, 5000], 'Events per ICS file.'),
  maxContacts: int('niche.contacts.maxCards', 'cards', [1000, 1, 10_000], 'Cards per VCF file.'),
  maxCells: int('niche.notebook.maxCells', 'cells', [200, 1, 2000], 'Cells per notebook.'),
  maxTexChars: int(
    'niche.tex.maxChars',
    'characters',
    [500_000, 1000, 2_000_000],
    'Characters of one LaTeX file.',
  ),
  maxChapters: int('niche.epub.maxChapters', 'chapters', [200, 1, 1000], 'Chapters per book.'),
  stlMaxBodies: int('niche.stl.maxOperations', 'shapes', [100, 1, 200], 'Shapes and cuts per STL.'),
  stlMaxDimensionMm: int(
    'niche.stl.maxDimensionMm',
    'millimetres',
    [1000, 1, 10_000],
    'Largest coordinate of an STL shape.',
  ),
  stlMaxTriangles: int(
    'niche.stl.maxTriangles',
    'triangles',
    [200_000, 100, 1_000_000],
    'Triangles per STL file.',
  ),
});
