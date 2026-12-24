import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import type { VerifyLimits } from './verify.types';

/** Every limit and switch of output verification (rules/76). The host service registers these. */
const GROUP = 'Output verification';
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
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

export const OUTPUT_VERIFY_SETTINGS = {
  timeoutMs: int(
    'output.verify.timeout_ms',
    'ms',
    [20_000, 1_000, 120_000],
    'Longest time spent checking one finished file. A file not checked in time is not delivered.',
  ),
  maxBytes: int(
    'output.verify.max_bytes',
    'bytes',
    [50 * MB, MB, 200 * MB],
    'Largest finished file that is checked and delivered.',
  ),
  maxXmlPartBytes: int(
    'output.verify.max_xml_part_bytes',
    'bytes',
    [32 * MB, MB, 128 * MB],
    'Largest single XML part inside a Word, Excel or PowerPoint file.',
  ),
  maxArchiveEntries: int(
    'output.verify.max_archive_entries',
    'entries',
    [2_000, 10, 20_000],
    'Most entries in a zip or Office file.',
  ),
  maxExpandedBytes: int(
    'output.verify.max_expanded_bytes',
    'bytes',
    [200 * MB, MB, 1_024 * MB],
    'Largest total size of a zip or Office file once unpacked.',
  ),
  maxExpandRatio: int(
    'output.verify.max_expand_ratio',
    'times',
    [200, 10, 2_000],
    'Largest unpacked-to-packed ratio. Applies only above 1 MB unpacked.',
  ),
  maxPages: int(
    'output.verify.max_pages',
    'pages',
    [500, 1, 5_000],
    'Most pages in a finished PDF.',
  ),
  minTextCoveragePercent: int(
    'output.verify.min_text_coverage_percent',
    'percent',
    [90, 10, 100],
    'Share of the source letters and digits a conversion must keep.',
  ),
  placeholderCheckEnabled: flag(
    'output.verify.placeholder_check_enabled',
    'Refuse written files that still hold placeholders such as [insert name].',
  ),
  echoCheckEnabled: flag(
    'output.verify.echo_check_enabled',
    'Refuse written files that only repeat the request.',
  ),
} as const;

type SettingReadFunction = <TValue>(definition: { key: string; default: TValue }) => TValue;

/** The limits from a settings reader; with none, the registry defaults. */
export function verifyLimitsFrom(
  read: SettingReadFunction = (definition) => definition.default,
): VerifyLimits {
  const settings = OUTPUT_VERIFY_SETTINGS;
  return {
    timeoutMs: read<number>(settings.timeoutMs),
    maxBytes: read<number>(settings.maxBytes),
    maxXmlPartBytes: read<number>(settings.maxXmlPartBytes),
    maxArchiveEntries: read<number>(settings.maxArchiveEntries),
    maxExpandedBytes: read<number>(settings.maxExpandedBytes),
    maxExpandRatio: read<number>(settings.maxExpandRatio),
    maxPages: read<number>(settings.maxPages),
    minTextCoveragePercent: read<number>(settings.minTextCoveragePercent),
    placeholderCheckEnabled: read<boolean>(settings.placeholderCheckEnabled),
    echoCheckEnabled: read<boolean>(settings.echoCheckEnabled),
  };
}
