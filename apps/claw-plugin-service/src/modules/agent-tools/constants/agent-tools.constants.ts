/** The answer names the caller's tools: never cached by a proxy or a browser. */
export const AGENT_TOOLS_CACHE_CONTROL = 'private, no-store';

/**
 * The totals and text lengths of one answer (agentTools.maxTools, agentTools.descriptionMaxChars,
 * agentTools.labelMaxChars, agentTools.installsMax, agentTools.serversMax) are admin settings: see
 * RuntimeSettingsManager.loadAgentTools.
 */

// invariant(provider-limit): a model provider refuses a function name longer than 64 characters, and `plugin_<slug>_<tool>` is sent as one.
export const AGENT_TOOL_NATIVE_NAME_MAX = 64;

/** The local tool name pattern the snapshot manager enforces; re-checked on every read. */
export const AGENT_TOOL_LOCAL_NAME_PATTERN = /^[a-z0-9_]{1,40}$/u;

/**
 * Where the signed-in user connects, signs in to or approves a platform in the web app. A path, never a
 * host: the extension joins it to the site address it already trusts.
 */
export const AGENT_TOOLS_CONNECT_PATH = '/plugins/installed';
export const AGENT_TOOLS_SERVERS_PATH = '/plugins/servers';
