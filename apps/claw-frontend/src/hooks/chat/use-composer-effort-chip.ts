import { ComposerEffort } from '@/enums/composer-effort.enum';
import { useEffortOptions } from '@/hooks/chat/use-effort-options';
import { useTranslation } from '@/lib/i18n';
import { useComposerEffortStore } from '@/stores/composer-effort.store';
import type { EffortModel, UseComposerEffortChipReturn } from '@/types/composer-effort.types';
import { effortLabelKey, shownEffortOf } from '@/utilities/composer-effort.utility';

/** The chip's words, or null while there is nothing to warn about: no pick, Instant, or the choice switched off. */
export function useComposerEffortChip(
  effortModel: EffortModel | null | undefined,
): UseComposerEffortChipReturn | null {
  const { t } = useTranslation();
  const effort = useComposerEffortStore((state) => state.effort);
  const options = useEffortOptions(effortModel);
  const shown = shownEffortOf(effort, options);
  const labelKey = effortLabelKey(shown);
  if (options?.enabled !== true || effort === null || shown === ComposerEffort.INSTANT) {
    return null;
  }
  const level = t(labelKey ?? 'chat.composerMenu.effortLabel');

  return { level, label: t('chat.composerMenu.effortChipLabel', { value: level }) };
}
