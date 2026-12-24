'use client';

import { PluginConnectPrompts } from '@/components/chat/plugin-connect-prompts';
import { PluginConsentPrompts } from '@/components/chat/plugin-consent-prompts';
import type { PluginPromptsHostProps } from '@/types/plugin-connect.types';

/**
 * Every question a platform tool can ask while a turn waits, in one place: "connect this
 * platform first" and "allow this action". Normal chat, Compare (page and in a thread) and the
 * labs all mount this one component, so the questions look and behave the same everywhere.
 */
export function PluginPromptsHost({
  conversationId = null,
}: PluginPromptsHostProps): React.ReactElement {
  return (
    <>
      <PluginConnectPrompts conversationId={conversationId} />
      <PluginConsentPrompts />
    </>
  );
}
