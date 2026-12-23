import { CONVERT_REGISTRIES } from '@claw/shared-convert';
import { OUTPUT_VERIFY_SETTINGS } from '@claw/shared-output-verify';
import { combineRegistries, defineRegistry } from '@claw/shared-settings';

import { fileSettingsRegistry } from './file.settings';

/**
 * Every setting this service stores and serves: its own, those of the convert worker (which has no
 * database: the values travel with each job), and those of the check of a finished file.
 */
export const hostedSettingsRegistry = combineRegistries(
  fileSettingsRegistry,
  ...CONVERT_REGISTRIES,
  defineRegistry('output', OUTPUT_VERIFY_SETTINGS),
);
