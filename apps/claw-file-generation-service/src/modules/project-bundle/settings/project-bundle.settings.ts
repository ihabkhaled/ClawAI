import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Every limit and on/off switch of website and code project bundles (rules/76). */
const GROUP = 'Websites and code projects';
const KB = 1024;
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

export const projectBundleSettings = defineRegistry('project', {
  enabled: flag('project.enabled', 'Build websites and code projects as ZIP files.'),
  editEnabled: flag('project.edit.enabled', 'Edit an existing project ZIP.'),
  maxFiles: int('project.maxFiles', 'files', [200, 1, 1000], 'Files in one project.'),
  maxFileBytes: int('project.maxFileBytes', 'bytes', [256 * KB, KB, 2 * MB], 'One file.'),
  maxTotalBytes: int(
    'project.maxTotalBytes',
    'bytes',
    [5 * MB, KB, 20 * MB],
    'All files unpacked.',
  ),
  maxZipBytes: int('project.maxZipBytes', 'bytes', [5 * MB, KB, 20 * MB], 'The finished ZIP.'),
  maxPathLength: int('project.maxPathLength', 'characters', [200, 20, 400], 'One file path.'),
  maxDepth: int('project.maxDepth', 'folders', [10, 1, 30], 'Folder depth of one path.'),
  maxManifestBytes: int(
    'project.maxManifestBytes',
    'bytes',
    [256 * KB, KB, 2 * MB],
    'The file list the model writes first.',
  ),
  maxResponseBytes: int(
    'project.maxResponseBytes',
    'bytes',
    [8 * MB, KB, 32 * MB],
    'All model answers of one project together.',
  ),
  maxGenerationRounds: int(
    'project.maxGenerationRounds',
    'rounds',
    [8, 1, 30],
    'Model calls for the files, re-asks included.',
  ),
  maxRepairRounds: int(
    'project.maxRepairRounds',
    'rounds',
    [1, 0, 3],
    'Repair calls after a failed check.',
  ),
  maxDurationMs: int(
    'project.maxDurationMs',
    'milliseconds',
    [600_000, 30_000, 1_800_000],
    'The whole project, model calls included.',
  ),
  verifyTimeoutMs: int(
    'project.verifyTimeoutMs',
    'milliseconds',
    [30_000, 1000, 120_000],
    'Checking and packing; the worker is stopped after this long.',
  ),
  verifyMemoryMb: int(
    'project.verifyMemoryMb',
    'megabytes',
    [512, 128, 2048],
    'Heap of the checking worker.',
  ),
});
