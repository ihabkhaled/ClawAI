import type { AgentToolsSettings } from '../../runtime-settings/types/runtime-settings.types';

/** The seeded defaults of the agentTools.* settings: the numbers these specs used to read as constants. */
export const AGENT_TOOLS_LIMITS: AgentToolsSettings = {
  toolsMax: 300,
  descriptionMaxChars: 300,
  labelMaxChars: 80,
  installsMax: 500,
  serversMax: 100,
};
