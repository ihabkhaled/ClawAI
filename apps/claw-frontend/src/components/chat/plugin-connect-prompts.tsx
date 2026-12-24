'use client';

import { PluginConnectCard } from '@/components/chat/plugin-connect-card';
import { usePluginConnectPrompts } from '@/hooks/plugins/use-plugin-connect-prompts';
import { useTranslation } from '@/lib/i18n';
import type { PluginPromptsHostProps } from '@/types/plugin-connect.types';

/**
 * The connect cards waiting in the conversation. Mounted while a reply is in flight; it finds the
 * open questions on the server, so a reload or a reconnected stream shows the same cards. Renders
 * nothing when nothing is waiting.
 */
export function PluginConnectPrompts({
  conversationId = null,
}: PluginPromptsHostProps): React.ReactElement | null {
  const { t } = useTranslation();
  const prompts = usePluginConnectPrompts({ conversationId });
  if (prompts.cards.length === 0) {
    return null;
  }
  return (
    <section
      aria-label={t('pluginConnect.card.listLabel')}
      aria-live="assertive"
      data-testid="plugin-connect-prompts"
      className="flex w-full min-w-0 flex-col gap-2"
    >
      {prompts.cards.map((card) => (
        <PluginConnectCard
          key={card.request.id}
          card={card}
          busy={prompts.isDeciding}
          onConnect={prompts.connect}
          onDecline={prompts.decline}
          onExpired={prompts.refresh}
        />
      ))}
    </section>
  );
}
