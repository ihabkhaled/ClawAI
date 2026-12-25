import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** How Highlight's vendor costs reach the users' monthly money limit (rule 76). */
const GROUP = 'Highlight plan cost records';

function intSetting(input: {
  key: string;
  unit: string;
  default: number;
  min: number;
  max: number;
  description: string;
}): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

export const highlightCostSettings = defineRegistry('highlight-cost', {
  batchSize: intSetting({
    key: 'highlight-cost.batchSize',
    unit: 'rows',
    default: 50,
    min: 1,
    max: 500,
    description: 'Highlight cost rows one server copy sends to the plan limit in one pass.',
  }),
  intervalSeconds: intSetting({
    key: 'highlight-cost.intervalSeconds',
    unit: 'seconds',
    default: 60,
    min: 10,
    max: 3600,
    description: 'Wait between two passes that send Highlight costs to the plan limit.',
  }),
  settleSeconds: intSetting({
    key: 'highlight-cost.settleSeconds',
    unit: 'seconds',
    default: 1800,
    min: 60,
    max: 86_400,
    description: 'Age a Highlight cost must reach before it is sent, so late replies have arrived.',
  }),
  retrySeconds: intSetting({
    key: 'highlight-cost.retrySeconds',
    unit: 'seconds',
    default: 300,
    min: 30,
    max: 86_400,
    description: 'Wait before a cost the account service did not answer is sent again.',
  }),
});
