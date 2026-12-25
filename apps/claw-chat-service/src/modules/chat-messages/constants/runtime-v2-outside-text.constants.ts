/**
 * The agent's own rule for text from outside the user's machine, kept the same here so a chat answer on the agent
 * engine marks a conversation exactly when the client would (`outside-text.constants.ts` of the coding agent).
 */

/** Tools whose every answer is text somebody else wrote: pages, servers, pull request threads. */
export const RUNTIME_V2_OUTSIDE_TOOLS: readonly string[] = [
  'workspace.web',
  'workspace.pr',
  'workspace.pull-request',
];

/** Tools that are outside text except for the operations that only read local settings. */
export const RUNTIME_V2_LOCAL_OPERATIONS: ReadonlyMap<string, readonly string[]> = new Map([
  ['runtime.mcp', ['servers']],
  ['ssh.read', ['hosts']],
]);

/** Tools that reach whatever address they are given: only an address off that machine counts. */
export const RUNTIME_V2_ADDRESS_TOOLS: readonly string[] = [
  'browser.page',
  'workspace.browser',
  'http.request',
];

export const RUNTIME_V2_ADDRESS_KEYS: readonly string[] = ['url', 'finalUrl'];

export const RUNTIME_V2_LOOPBACK_HOST =
  /^(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\]|host\.docker\.internal)$/iu;

/** Every name under this ending is that machine too. */
export const RUNTIME_V2_LOOPBACK_SUFFIX = '.localhost';

// invariant(security): how far into a record an address is looked for
export const RUNTIME_V2_ADDRESS_DEPTH = 6;
