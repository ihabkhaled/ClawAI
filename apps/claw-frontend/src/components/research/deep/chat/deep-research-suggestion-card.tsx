import { Telescope } from 'lucide-react';

import { ChatLimitNoticeCard } from '@/components/chat/chat-limit-notice-card';
import { DeepResearchGateDialogLazy } from '@/components/research/deep/chat/deep-research-gate-dialog.lazy';
import { DeepResearchScopeFields } from '@/components/research/deep/deep-research-scope-fields';
import { Button } from '@/components/ui/button';
import { useDeepResearchSuggestion } from '@/hooks/research/use-deep-research-suggestion';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchSuggestionCardProps } from '@/types/deep-research-chat.types';

/** AUTO's offer under an answer. Nothing starts until the button is pressed. */
export function DeepResearchSuggestionCard({
  message,
  suggestion,
}: DeepResearchSuggestionCardProps): React.ReactElement | null {
  const { t, locale } = useTranslation();
  const view = useDeepResearchSuggestion(
    message.threadId,
    message.id,
    {
      provider: message.provider,
      model: message.model,
    },
    suggestion.preflight ?? null,
  );
  const caption = view.caption;
  if (view.isUnavailable) {
    return null;
  }
  return (
    <aside
      aria-label={t('deepResearchChat.suggestion.title')}
      data-testid="deep-research-suggestion"
      className="bg-card flex w-full min-w-0 flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <p className="flex items-center gap-2 font-medium">
        <Telescope className="size-4 shrink-0" aria-hidden="true" />
        {t('deepResearchChat.suggestion.title')}
      </p>
      <p className="text-muted-foreground text-xs">
        {t('deepResearchChat.suggestion.usesOne')}
        {caption === null ? '' : ` ${t(caption.captionKey, caption.captionParams)}`}
      </p>
      <DeepResearchScopeFields
        t={t}
        locale={locale}
        draft={view.scope}
        onChange={view.changeScope}
      />
      <div>
        <Button
          size="sm"
          onClick={view.run}
          disabled={view.isBusy || (caption !== null && !caption.selectable)}
        >
          {t('deepResearchChat.suggestion.run')}
        </Button>
      </div>
      {view.limitNotice === null ? null : <ChatLimitNoticeCard notice={view.limitNotice} />}
      {view.guard.isOpen ? (
        <DeepResearchGateDialogLazy
          gate={view.guard.gate}
          open={view.guard.isOpen}
          onConfirm={view.guard.confirm}
          onClose={view.guard.close}
          disclosure={view.guard.disclosure}
        />
      ) : null}
    </aside>
  );
}
