'use client';

import { ROUTING_MODE_LABEL_KEYS } from '@/constants';
import { useTranslation } from '@/lib/i18n';
import type { ChatThreadRoutingMetaProps } from '@/types/chat-thread-routing-meta.types';
import { codeLabel } from '@/utilities/code-label.utility';

/** The line beside a conversation's title: how it is routed, and the model that answered last. */
export function ChatThreadRoutingMeta({
  routingMode,
  lastModel,
}: ChatThreadRoutingMetaProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <p className="text-muted-foreground flex min-w-0 items-baseline text-[11px] leading-tight sm:max-w-[40%] sm:shrink-0">
      <span className="shrink-0 whitespace-nowrap" data-testid="chat-thread-routing-mode">
        {codeLabel(ROUTING_MODE_LABEL_KEYS, routingMode, t)}
      </span>
      {/* Only show the last-model meta on sm+ — on mobile the title truncation already eats most of
          the row width. */}
      {lastModel ? (
        <span className="truncate-fixed hidden min-w-0 sm:inline-block">
          &nbsp;· <bdi>{lastModel}</bdi>
        </span>
      ) : null}
    </p>
  );
}
