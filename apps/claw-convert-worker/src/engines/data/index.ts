import { dataEngineSettings, settingValues } from '@claw/shared-convert';

import { DataEngine } from './data.engine';
import type { DataSettingValues } from './data.types';

export { DATA_REASON_MESSAGES, DATA_TRANSLATIONS } from './data-translations';

/** The registry defaults; the registry passes what an admin changed. */
export function createDataEngine(overrides: Partial<DataSettingValues> = {}): DataEngine {
  return new DataEngine({ ...settingValues(dataEngineSettings), ...overrides });
}

export const dataEngine = createDataEngine();
