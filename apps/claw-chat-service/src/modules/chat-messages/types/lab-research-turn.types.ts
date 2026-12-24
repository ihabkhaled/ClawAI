import type { PluginRef } from './plugin-tools.types';

/** What the research gate of a lab reads of its request: enough to tell a turn about a connected app. */
export type LabResearchTurn = {
  content?: string | undefined;
  threadId?: string | undefined;
  pluginRefs?: readonly PluginRef[] | undefined;
};
