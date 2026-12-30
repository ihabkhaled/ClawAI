'use client';

import { Gauge } from 'lucide-react';

import { ComposerPlusMenuItem } from '@/components/chat/composer-plus-menu-item';
import { ComposerEffort } from '@/enums/composer-effort.enum';
import { ComposerPlusMenuView as View } from '@/enums/composer-plus-menu-view.enum';
import { useEffortOptions } from '@/hooks/chat/use-effort-options';
import { useTranslation } from '@/lib/i18n';
import { useComposerEffortStore } from '@/stores/composer-effort.store';
import type { ComposerPlusMenuEffortItemProps } from '@/types/composer-plus-menu.types';
import { effortLabelKey } from '@/utilities/composer-effort.utility';

/** The "Effort" row of the "+" menu, showing the level in use. Absent while the server's switch is off. */
export function ComposerPlusMenuEffortItem({
  effortModel,
  onClick,
}: ComposerPlusMenuEffortItemProps): React.ReactElement | null {
  const { t } = useTranslation();
  const effort = useComposerEffortStore((state) => state.effort);
  const options = useEffortOptions(effortModel);
  if (options?.enabled !== true) {
    return null;
  }

  return (
    <ComposerPlusMenuItem
      icon={Gauge}
      label={t('chat.composerMenu.effortLabel')}
      hint={t('chat.composerMenu.effortHint')}
      trailing={t(
        effortLabelKey(effort ?? ComposerEffort.INSTANT) ?? 'chat.composerMenu.effortInstant',
      )}
      opensPanel
      returnKey={View.EFFORT}
      onClick={onClick}
    />
  );
}
