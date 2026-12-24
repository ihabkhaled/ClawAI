import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Every limit and switch of whole-document translation (rules/76). */
const GROUP = 'Document translation';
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

export const documentTranslationSettings = defineRegistry('doctranslate', {
  enabled: flag('doctranslate.enabled', 'Translate whole documents.'),
  docxEnabled: flag('doctranslate.docx.enabled', 'Translate DOCX files.'),
  xlsxEnabled: flag('doctranslate.xlsx.enabled', 'Translate XLSX files.'),
  pptxEnabled: flag('doctranslate.pptx.enabled', 'Translate PPTX files.'),
  subtitlesEnabled: flag('doctranslate.subtitles.enabled', 'Translate SRT and VTT files.'),
  textEnabled: flag('doctranslate.text.enabled', 'Translate TXT and Markdown files.'),
  maxInputBytes: int(
    'doctranslate.maxInputBytes',
    'bytes',
    [10 * MB, 1024, 50 * MB],
    'Largest file that is translated.',
  ),
  maxOutputBytes: int(
    'doctranslate.maxOutputBytes',
    'bytes',
    [20 * MB, 1024, 100 * MB],
    'Largest translated file.',
  ),
  maxUnpackedBytes: int(
    'doctranslate.maxUnpackedBytes',
    'bytes',
    [40 * MB, MB, 200 * MB],
    'Unpacked size of a DOCX, XLSX or PPTX.',
  ),
  maxEntries: int(
    'doctranslate.maxEntries',
    'entries',
    [2000, 10, 10_000],
    'Parts inside a DOCX, XLSX or PPTX.',
  ),
  maxXmlElements: int(
    'doctranslate.maxXmlElements',
    'elements',
    [1_000_000, 1000, 5_000_000],
    'XML elements read in one DOCX, XLSX or PPTX. It bounds the memory one file can take.',
  ),
  maxSegments: int(
    'doctranslate.maxSegments',
    'segments',
    [5000, 1, 50_000],
    'Paragraphs, cells or cues in one file.',
  ),
  maxLines: int(
    'doctranslate.maxLines',
    'lines',
    [100_000, 100, 1_000_000],
    'Lines in a TXT, Markdown, SRT or VTT file, blank ones included. It bounds the memory one file can take.',
  ),
  maxChars: int(
    'doctranslate.maxChars',
    'characters',
    [200_000, 100, 2_000_000],
    'Text to translate in one file.',
  ),
  maxSegmentChars: int(
    'doctranslate.maxSegmentChars',
    'characters',
    [8000, 100, 50_000],
    'Longest single paragraph or cell.',
  ),
  batchSegments: int(
    'doctranslate.batchSegments',
    'segments',
    [40, 1, 200],
    'Segments in one model call.',
  ),
  batchChars: int(
    'doctranslate.batchChars',
    'characters',
    [6000, 200, 40_000],
    'Characters in one model call.',
  ),
  maxAttempts: int(
    'doctranslate.maxAttempts',
    'attempts',
    [3, 1, 5],
    'Model calls for one batch before the job fails.',
  ),
  maxLengthPercent: int(
    'doctranslate.maxLengthPercent',
    'percent',
    [400, 150, 1000],
    'Longest accepted translation, compared with its source.',
  ),
  timeoutMs: int(
    'doctranslate.timeoutMs',
    'milliseconds',
    [600_000, 100, 1_800_000],
    'Wall-clock limit of one translation.',
  ),
  maxConcurrentJobs: int(
    'doctranslate.maxConcurrentJobs',
    'jobs',
    [2, 1, 8],
    'Translations at once; further ones are answered "busy".',
  ),
  charsPerToken: int(
    'doctranslate.estimate.charsPerToken',
    'characters',
    [3, 1, 8],
    'Characters counted as one token when reserving.',
  ),
  outputPercent: int(
    'doctranslate.estimate.outputPercent',
    'percent',
    [130, 50, 400],
    'Expected output tokens compared with input tokens when reserving.',
  ),
  batchOverheadTokens: int(
    'doctranslate.estimate.batchOverheadTokens',
    'tokens',
    [300, 0, 4000],
    'Instruction tokens reserved per model call.',
  ),
});
