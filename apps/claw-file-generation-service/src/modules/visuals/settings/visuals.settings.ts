import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Every limit and switch of diagram and chart rendering (rules/76). */
const GROUP = 'Diagrams and charts';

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

export const visualsSettings = defineRegistry('visuals', {
  enabled: flag('visuals.enabled', 'Draw diagrams and charts.'),
  svgEnabled: flag('visuals.svg.enabled', 'Offer SVG output.'),
  pngEnabled: flag('visuals.png.enabled', 'Offer PNG output.'),
  pdfEnabled: flag('visuals.pdf.enabled', 'Offer PDF output.'),
  maxNodes: int(
    'visuals.maxNodes',
    'nodes',
    [150, 2, 500],
    'Boxes, topics or events in one picture.',
  ),
  maxEdges: int('visuals.maxEdges', 'edges', [300, 1, 1000], 'Arrows in one flowchart.'),
  maxSeries: int('visuals.maxSeries', 'series', [12, 1, 24], 'Data series in one chart.'),
  maxPoints: int('visuals.maxPoints', 'points', [5000, 10, 20_000], 'Data points in one chart.'),
  maxPieSlices: int('visuals.maxPieSlices', 'slices', [12, 2, 24], 'Slices of a pie or donut.'),
  maxLabelChars: int(
    'visuals.maxLabelChars',
    'characters',
    [200, 10, 1000],
    'Length of one label.',
  ),
  maxSpecBytes: int(
    'visuals.maxSpecBytes',
    'bytes',
    [262_144, 1024, 1_048_576],
    'The description of one picture.',
  ),
  maxDataBytes: int(
    'visuals.maxDataBytes',
    'bytes',
    [2_097_152, 1024, 10_485_760],
    'CSV read for one chart.',
  ),
  maxRows: int('visuals.maxRows', 'rows', [50_000, 10, 200_000], 'CSV rows read for one chart.'),
  pngScale: int(
    'visuals.pngScale',
    'times',
    [2, 1, 4],
    'PNG pixels per point; lowered when a large picture would pass the size limit.',
  ),
  maxPngSidePx: int('visuals.maxPngSidePx', 'pixels', [8000, 500, 16_000], 'Longest PNG side.'),
  maxPngPixels: int(
    'visuals.maxPngPixels',
    'pixels',
    [32_000_000, 1_000_000, 64_000_000],
    'PNG area.',
  ),
  maxOutputBytes: int(
    'visuals.maxOutputBytes',
    'bytes',
    [20_971_520, 1_048_576, 104_857_600],
    'Total size of the files of one picture.',
  ),
  renderTimeoutMs: int(
    'visuals.renderTimeoutMs',
    'milliseconds',
    [20_000, 1000, 120_000],
    'The render process is killed after this long.',
  ),
  renderMemoryMb: int(
    'visuals.renderMemoryMb',
    'megabytes',
    [512, 128, 2048],
    'JavaScript heap of the render process.',
  ),
  renderMaxProcessMb: int(
    'visuals.renderMaxProcessMb',
    'megabytes',
    [1024, 256, 4096],
    'All memory of the render process, drawing engine included; it is stopped above this.',
  ),
  maxConcurrentRenders: int(
    'visuals.maxConcurrentRenders',
    'renders',
    [2, 1, 8],
    'Renders at once on one server; further ones wait in the queue.',
  ),
});
