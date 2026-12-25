import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/**
 * What agent-service allows the coding agent to do (rule 76). Off by default: screen control is
 * released only after the 55 misuse cases pass for the released version of the extension.
 */
export const agentSettingsRegistry = defineRegistry('agent', {
  desktopControlAllowed: defineSetting({
    key: 'agent.desktopControlAllowed',
    type: SettingType.Bool,
    default: false,
    unit: 'on/off',
    description:
      'Let the coding agent operate an app inside its own isolated container. Every action still asks the person. Off refuses it for everyone.',
    group: 'Coding agent',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Dangerous,
    // Unreadable means off, which is the default.
    failMode: SettingFailMode.Default,
  }),
});
