import { useState } from 'react';

import type {
  DeepResearchSettingsDraft,
  UseDeepResearchAdminDataReturn,
  UseDeepResearchSettingsDraftReturn,
} from '@/types/deep-research.types';
import { settingsDraftOf, settingsRequestOf } from '@/utilities/deep-research.utility';

/** The platform settings as typed: the saved values until the admin changes one. */
export function useDeepResearchSettingsDraft(
  data: UseDeepResearchAdminDataReturn,
): UseDeepResearchSettingsDraftReturn {
  const [edit, setEdit] = useState<DeepResearchSettingsDraft | null>(null);
  const draft = edit ?? (data.view === null ? null : settingsDraftOf(data.view.settings));
  return {
    draft,
    changeSettings: (patch) => setEdit(draft === null ? null : { ...draft, ...patch }),
    saveSettings: () =>
      data.save(draft === null ? null : settingsRequestOf(draft), () => setEdit(null)),
  };
}
