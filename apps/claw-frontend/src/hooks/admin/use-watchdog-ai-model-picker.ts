import { useMemo } from 'react';

import { useAvailableModels } from '@/hooks/chat/use-available-models';
import { useTranslation } from '@/lib/i18n';
import type { WatchdogAiForm, WatchdogAiModelPicker } from '@/types/watchdog-response.types';
import {
  platformModelChainView,
  platformModelValue,
  textModelGroupsForProviders,
} from '@/utilities/platform-model-chain.utility';

/** The chat model list, kept to the providers the watchdog service says it can call (rules/71). */
export function useWatchdogAiModelPicker(
  providers: readonly string[],
  form: WatchdogAiForm | null,
): WatchdogAiModelPicker {
  const { t } = useTranslation();
  const { groupedModels, isLoading } = useAvailableModels();
  const offered = useMemo(
    () => textModelGroupsForProviders(groupedModels, providers),
    [groupedModels, providers],
  );
  const isKnown = !isLoading && offered.length > 0;
  const chosen =
    form === null || form.model === '' ? [] : [{ connector: form.provider, model: form.model }];
  const view = platformModelChainView(offered, chosen, isKnown, {
    group: t('platformModels.unavailableGroup'),
    tag: t('platformModels.unavailableTag'),
  });
  const empty = { value: platformModelValue({ connector: '', model: '' }), isUnavailable: false };
  return { groups: view.groups, row: view.rows[0] ?? empty, isLoading, isKnown };
}
