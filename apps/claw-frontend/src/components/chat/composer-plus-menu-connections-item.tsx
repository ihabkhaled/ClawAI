'use client';

import { Plug } from 'lucide-react';

import { ComposerPlusMenuItem } from '@/components/chat/composer-plus-menu-item';
import { usePlatformConnectionsLink } from '@/hooks/plugins/use-platform-connections-link';
import { useTranslation } from '@/lib/i18n';
import type { ComposerPlusMenuConnectionsItemProps } from '@/types/composer-plus-menu.types';

/** "Platform connections" in the + menu: connect GitHub, Slack, Google and the rest, then ask for them in any chat. */
export function ComposerPlusMenuConnectionsItem({
  onDone,
}: ComposerPlusMenuConnectionsItemProps): React.ReactElement | null {
  const { t } = useTranslation();
  const link = usePlatformConnectionsLink(onDone);
  if (!link.available) {
    return null;
  }
  return (
    <ComposerPlusMenuItem
      icon={Plug}
      label={t('pluginConnect.menu.label')}
      hint={t('pluginConnect.menu.hint')}
      onClick={link.open}
    />
  );
}
