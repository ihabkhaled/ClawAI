'use client';

import { Fragment } from 'react';

import { PluginConnectPrompts } from '@/components/chat/plugin-connect-prompts';
import { PluginConsentPrompts } from '@/components/chat/plugin-consent-prompts';
import type { PluginPromptsHostProps } from '@/types/plugin-connect.types';

/**
 * Every question a platform tool can ask while a turn waits, in one place: "connect this
 * platform first" and "allow this action". Normal chat, Compare (page and in a thread) and the
 * labs all mount this one component, so the questions look and behave the same everywhere.
 * It only ever asks for its own conversation's questions; with no conversation yet it asks
 * nothing. The key drops one chat's state (poll clock, errors) when the chat changes.
 */
export function PluginPromptsHost({
  conversationId,
}: PluginPromptsHostProps): React.ReactElement | null {
  if (conversationId === null || conversationId === '') {
    return null;
  }
  return (
    <Fragment key={conversationId}>
      <PluginConnectPrompts conversationId={conversationId} />
      <PluginConsentPrompts conversationId={conversationId} />
    </Fragment>
  );
}
