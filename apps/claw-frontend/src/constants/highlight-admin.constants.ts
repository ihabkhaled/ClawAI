import { HighlightPolicyFieldKind, HighlightPolicySwitch } from '@/enums/highlight.enum';
import type {
  HighlightPolicyField,
  HighlightPolicyGlobalNumberKey,
  HighlightPolicyPlanNumberKey,
} from '@/types/highlight-admin.types';

export const HIGHLIGHT_BYTES_PER_MIB = 1_048_576;

export const HIGHLIGHT_DEFAULT_PLAN_PATH = 'defaultPlan';
export const HIGHLIGHT_PLANS_PATH = 'plans';
export const HIGHLIGHT_DENIED_PLATFORMS_PATH = 'deniedPlatforms';

export const HIGHLIGHT_POLICY_SWITCH_KEYS: Readonly<Record<HighlightPolicySwitch, string>> = {
  [HighlightPolicySwitch.FEATURE_ENABLED]: 'highlights.admin.featureEnabled',
  [HighlightPolicySwitch.KILL_SWITCH]: 'highlights.admin.killSwitch',
  [HighlightPolicySwitch.UPLOADS_ENABLED]: 'highlights.admin.uploadsEnabled',
};

const { INTEGER, OPTIONAL_INTEGER, MONEY, MEBIBYTES } = HighlightPolicyFieldKind;

export const HIGHLIGHT_POLICY_PLAN_FIELDS: ReadonlyArray<
  HighlightPolicyField<HighlightPolicyPlanNumberKey>
> = [
  { key: 'jobsPerMonth', labelKey: 'highlights.admin.jobsPerMonth', kind: OPTIONAL_INTEGER },
  { key: 'jobsPerDay', labelKey: 'highlights.admin.jobsPerDay', kind: INTEGER },
  { key: 'concurrentJobs', labelKey: 'highlights.admin.concurrentJobs', kind: INTEGER },
  { key: 'maxSourceSeconds', labelKey: 'highlights.admin.maxSourceSeconds', kind: INTEGER },
  { key: 'maxClips', labelKey: 'highlights.admin.maxClips', kind: INTEGER },
  { key: 'maxOutputHeight', labelKey: 'highlights.admin.maxOutputHeight', kind: INTEGER },
  {
    key: 'priceMicroUsdPerSourceMinute',
    labelKey: 'highlights.admin.pricePerMinute',
    kind: MONEY,
  },
  { key: 'priceMicroUsdPerRendition', labelKey: 'highlights.admin.pricePerRendition', kind: MONEY },
  { key: 'maxStoredBytes', labelKey: 'highlights.admin.maxStoredMib', kind: MEBIBYTES },
];

export const HIGHLIGHT_POLICY_GLOBAL_FIELDS: ReadonlyArray<
  HighlightPolicyField<HighlightPolicyGlobalNumberKey>
> = [
  { key: 'minClipMs', labelKey: 'highlights.admin.minClipMs', kind: INTEGER },
  { key: 'maxClipMs', labelKey: 'highlights.admin.maxClipMs', kind: INTEGER },
  { key: 'defaultClipMinMs', labelKey: 'highlights.admin.defaultClipMinMs', kind: INTEGER },
  { key: 'defaultClipMaxMs', labelKey: 'highlights.admin.defaultClipMaxMs', kind: INTEGER },
  {
    key: 'defaultApprovedMaxMicroUsd',
    labelKey: 'highlights.admin.defaultApprovedMax',
    kind: MONEY,
  },
  { key: 'maxApprovedMaxMicroUsd', labelKey: 'highlights.admin.maxApprovedMax', kind: MONEY },
  {
    key: 'platformDailyBudgetMicroUsd',
    labelKey: 'highlights.admin.platformDailyBudget',
    kind: MONEY,
  },
  { key: 'minPickedModels', labelKey: 'highlights.admin.minPickedModels', kind: INTEGER },
  { key: 'maxPickedModels', labelKey: 'highlights.admin.maxPickedModels', kind: INTEGER },
  { key: 'minVisionModels', labelKey: 'highlights.admin.minVisionModels', kind: INTEGER },
  { key: 'minJudgeModels', labelKey: 'highlights.admin.minJudgeModels', kind: INTEGER },
  { key: 'maxActiveJobs', labelKey: 'highlights.admin.maxActiveJobs', kind: INTEGER },
  { key: 'workerSlots', labelKey: 'highlights.admin.workerSlots', kind: INTEGER },
  { key: 'ffmpegThreads', labelKey: 'highlights.admin.ffmpegThreads', kind: INTEGER },
  { key: 'maxSourceHeight', labelKey: 'highlights.admin.maxSourceHeight', kind: INTEGER },
  { key: 'maxSourceBytes', labelKey: 'highlights.admin.maxSourceMib', kind: MEBIBYTES },
  { key: 'diskBudgetBytes', labelKey: 'highlights.admin.diskBudgetMib', kind: MEBIBYTES },
  { key: 'minFreeDiskBytes', labelKey: 'highlights.admin.minFreeDiskMib', kind: MEBIBYTES },
  { key: 'sourceRetentionHours', labelKey: 'highlights.admin.sourceRetentionHours', kind: INTEGER },
  { key: 'clipRetentionDays', labelKey: 'highlights.admin.clipRetentionDays', kind: INTEGER },
  { key: 'jobRetentionDays', labelKey: 'highlights.admin.jobRetentionDays', kind: INTEGER },
  { key: 'jobMaxRunHours', labelKey: 'highlights.admin.jobMaxRunHours', kind: INTEGER },
  {
    key: 'youtubeDailyInsertCap',
    labelKey: 'highlights.admin.youtubeDailyInsertCap',
    kind: INTEGER,
  },
  { key: 'userDailyUploadCap', labelKey: 'highlights.admin.userDailyUploadCap', kind: INTEGER },
];
