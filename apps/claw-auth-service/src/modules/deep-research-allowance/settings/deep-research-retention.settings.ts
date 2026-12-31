import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** 0 means never deleted. The bounds match the CHECK on `plans.deep_research_retention_days`. */
const retentionSetting = (plan: string, days: number): SettingDefinition<SettingType.Int> =>
  defineSetting({
    key: `auth.deepResearchRetentionDays${plan}`,
    type: SettingType.Int,
    default: days,
    min: 0,
    max: 3650,
    step: 1,
    unit: 'days',
    description: `Days a Deep research report is kept on the ${plan} plan when the plan itself states none. 0 means it is never deleted. A change touches only jobs started after it. Nothing reads it until the new price rule is released.`,
    group: 'Retention',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });

/**
 * How long each system plan's Deep research reports are kept (rule 76), keyed by plan slug. A number set on the
 * plan wins; a plan with no entry here (free, custom) uses the platform-wide retention of research-service.
 */
export const deepResearchRetentionByPlan = {
  starter: retentionSetting('Starter', 10),
  plus: retentionSetting('Plus', 15),
  pro: retentionSetting('Pro', 20),
  team: retentionSetting('Team', 30),
  scale: retentionSetting('Scale', 40),
  unlimited: retentionSetting('Unlimited', 0),
};

/** The same definitions under registry names, spread into `authSettingsRegistry`. */
export const deepResearchRetentionSettingDefinitions = {
  deepResearchRetentionDaysStarter: deepResearchRetentionByPlan.starter,
  deepResearchRetentionDaysPlus: deepResearchRetentionByPlan.plus,
  deepResearchRetentionDaysPro: deepResearchRetentionByPlan.pro,
  deepResearchRetentionDaysTeam: deepResearchRetentionByPlan.team,
  deepResearchRetentionDaysScale: deepResearchRetentionByPlan.scale,
  deepResearchRetentionDaysUnlimited: deepResearchRetentionByPlan.unlimited,
};
