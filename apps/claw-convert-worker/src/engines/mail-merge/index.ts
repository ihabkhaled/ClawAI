import { dataEngineSettings, mailMergeSettings, settingValues } from '@claw/shared-convert';

import type { DataSettingValues } from '../data/data.types';
import { MailMergeEngine } from './mail-merge.engine';
import type { MailMergeValues } from './mail-merge.types';

export { mailMergeTranslations } from './mail-merge-translations';

/** The registry defaults; the registry passes what an admin changed, the table's bounds included. */
export function createMailMergeEngine(
  overrides: Partial<MailMergeValues> = {},
  data: DataSettingValues = settingValues(dataEngineSettings),
): MailMergeEngine {
  return new MailMergeEngine({ ...settingValues(mailMergeSettings), ...overrides }, data);
}

export const mailMergeEngine = createMailMergeEngine();
