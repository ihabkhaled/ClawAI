import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research report';

/** One whole-number setting. */
function reportSetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  description: string;
  danger?: SettingDanger;
}): ReturnType<typeof defineSetting<SettingType.Int>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    step: 1,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: input.danger ?? SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/**
 * What a person may do with a finished Deep research report (rule 76): edit it, and read it translated. A translation
 * is a paid call the PLATFORM pays, so it is off by default and every call is held against a daily limit first.
 */
export const deepReportSettings = {
  translationEnabled: defineSetting({
    key: 'research.deepReport.translationEnabled',
    type: SettingType.Bool,
    default: false,
    unit: '',
    description:
      'Lets the owner of a finished Deep research report, and signed-in readers of its shared link, ask for it in another language. The platform pays the model call, not the user. Off by default: no new translation is made while off, saved ones stay readable.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  translationDailyCapMicroUsd: reportSetting({
    key: 'research.deepReport.translationDailyCapMicroUsd',
    default: 1_000_000,
    min: 0,
    max: 1_000_000_000,
    unit: 'micro-USD',
    description:
      'The most all report translations of one UTC day may cost the platform. The worst case of a whole translation is held against it before the first call; 0 stops every new translation.',
    danger: SettingDanger.Dangerous,
  }),
  translationsPerUserPerDay: reportSetting({
    key: 'research.deepReport.translationsPerUserPerDay',
    default: 10,
    min: 0,
    max: 500,
    unit: 'translations',
    description:
      'How many new report translations one signed-in user may start in one UTC day, of their own reports and of shared ones together. Reading a saved translation is not counted.',
  }),
  translationCacheSeconds: reportSetting({
    key: 'research.deepReport.translationCacheSeconds',
    default: 3_600,
    min: 60,
    max: 86_400,
    unit: 'seconds',
    description:
      'How long a finished report translation stays in Redis in front of the database, where it is kept for as long as the report.',
  }),
  translationChunkChars: reportSetting({
    key: 'research.deepReport.translationChunkChars',
    default: 6_000,
    min: 1_000,
    max: 20_000,
    unit: 'characters',
    description: 'A report is translated in parts of at most this length, cut between paragraphs.',
  }),
  translationCallSeconds: reportSetting({
    key: 'research.deepReport.translationCallSeconds',
    default: 90,
    min: 10,
    max: 600,
    unit: 'seconds',
    description: 'How long one translation call may take.',
  }),
  translationStaleMinutes: reportSetting({
    key: 'research.deepReport.translationStaleMinutes',
    default: 30,
    min: 5,
    max: 720,
    unit: 'minutes',
    description:
      'A translation still unfinished after this long (a restart) may be started again. Its earlier hold stays counted for the day.',
  }),
  maxRevisions: reportSetting({
    key: 'research.deepReport.maxRevisions',
    default: 50,
    min: 1,
    max: 500,
    unit: 'revisions',
    description: 'How many edited versions one report may have.',
  }),
} as const;
