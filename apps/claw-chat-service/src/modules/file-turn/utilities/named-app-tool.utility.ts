import type { FileIntent } from '@claw/shared-types';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { PluginInvokePort } from '../../chat-messages/clients/plugin-invoke.port';
import { documentWish } from '../../chat-messages/utilities/platform-first.utility';
import { readPluginRefs } from '../../chat-messages/utilities/plugin-refs.utility';
import type { FileTurnRequest } from '../types/file-turn.types';
import { latestUserMessage } from './file-candidates.utility';

/**
 * The words of a message that could be a tool's own name: they hold an underscore once hyphens read as
 * one (`export-mermaid`). A word with a file extension stays whole, so `create_diagram.py` is no tool.
 * One-word tool names ("validate", "search") are everyday words and never count.
 */
function toolLikeWords(text: string): ReadonlySet<string> {
  const found = text
    .toLowerCase()
    .replaceAll('-', '_')
    .match(/[a-z0-9_.]+/g);
  // The full stop that ends a sentence is not an extension.
  const words = (found ?? []).map((run) => run.split('.').filter((part) => part !== ''));
  return new Set(
    words.flatMap((parts) => (parts.length === 1 ? parts : [])).filter((w) => w.includes('_')),
  );
}

/** "write me a PDF about create_diagram": the words themselves ask for a document, so it is made. */
function asksForDocument(text: string, intent: FileIntent | undefined): boolean {
  if (intent === undefined || documentWish(intent) !== 'DOCUMENT') return false;
  const lower = text.toLowerCase();
  return intent.outputFormats.some((format) => lower.includes(format.trim().toLowerCase()));
}

/**
 * True when the message names, by its identifier, a tool of an app attached to it: the turn is that
 * app's, not the file maker's. Asks plugin-service only when both an app and such a word are there.
 * Never throws: any doubt keeps file work.
 */
export async function namesAttachedAppTool(
  plugins: PluginInvokePort | undefined,
  { userId, messages, turnIntent }: FileTurnRequest,
): Promise<boolean> {
  const latest = latestUserMessage(messages);
  if (plugins === undefined || latest === undefined) return false;
  const refs = readPluginRefs(latest.metadata);
  const words = toolLikeWords(latest.content);
  if (refs.length === 0 || words.size === 0) return false;
  if (asksForDocument(latest.content, turnIntent?.file)) return false;
  try {
    const { tools } = await plugins.resolve({ userId, surface: ChatSurface.CHAT, refs });
    return tools.some((tool) => words.has(tool.toolName.toLowerCase()));
  } catch {
    return false;
  }
}
