import type { DetectorCatalogEntry } from './detector-catalog.types';

/** MCP tool servers that users connect, and the calls made through them. */
export const MCP_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'suspicious-tool-argument': {
    watcher: 'mcp',
    title: 'A tool was called with suspicious input',
    meaning:
      'Input sent to a connected tool looks like a file path escape, a system command or a secret key.',
    falsePositives: 'A coding or file tool that is meant to receive paths or commands.',
    check: 'Look at the tool name, the user and which kind of pattern matched.',
    escalate: 'When the tool has no reason to receive it, or the same user keeps trying.',
  },
  'path-traversal': {
    watcher: 'mcp',
    title: 'Tool input tried to reach other files',
    meaning:
      'The name means input that climbs out of the allowed folder or names a system file. The tool watcher reports it inside suspicious-tool-argument, not as its own event.',
    falsePositives: 'A file tool given a relative path.',
    check: 'Look at the tool and the input pattern.',
    escalate: 'When the tool should never touch such files.',
  },
  'command-injection': {
    watcher: 'mcp',
    title: 'Tool input tried to run a command',
    meaning:
      'The name means input that tries to add a system command. The tool watcher reports it inside suspicious-tool-argument, not as its own event.',
    falsePositives: 'A coding tool that is meant to receive shell commands.',
    check: 'Look at the tool and the input pattern.',
    escalate: 'When the tool is not meant to run commands.',
  },
  'credential-shaped': {
    watcher: 'mcp',
    title: 'Tool input looks like it holds a secret',
    meaning:
      'The name means input that looks like an access key, a token or a private key. The tool watcher reports it inside suspicious-tool-argument, not as its own event.',
    falsePositives:
      'A random identifier that looks like a key, or a user who pasted their own key on purpose.',
    check: 'Find which tool received it and whether that tool sends data outside.',
    escalate: 'When a real secret reached an untrusted tool. Replace that secret.',
  },
  'suspicious-mcp-server': {
    watcher: 'mcp',
    title: 'A suspicious tool server was added',
    meaning:
      'A user added a tool server that points at an internal address, a bare number address or an odd name, or added more than 3 servers within 10 minutes.',
    falsePositives:
      'A user testing their own server, or adding several real servers in one sitting.',
    check: 'Read the reason and the server address.',
    escalate:
      'When it points at an internal or cloud settings address. The safety check should have refused it.',
  },
  'unexpected-connection-source': {
    watcher: 'mcp',
    title: 'A tool server connection went somewhere unexpected',
    meaning:
      'A tool server connection aimed at an internal or blocked address, or a server that worked before now connects to a different host.',
    falsePositives: 'The owner moved their server to a new host.',
    check: 'Compare the old and new host. See whether the attempt was refused.',
    escalate: 'When it reached an internal address, or the owner did not move the server.',
  },
  'connection-probing': {
    watcher: 'mcp',
    title: 'Repeated failed tool server connections',
    meaning:
      'One server or user had 5 or more failed connections within a minute. At 10 it is treated as a confirmed threat.',
    falsePositives: 'A server that is simply down while the app keeps retrying.',
    check: 'Look at the host and the failure reason.',
    escalate: 'When the host changes between attempts or points at internal addresses.',
  },
  'denied-call-burst': {
    watcher: 'mcp',
    title: 'Many refused tool calls',
    meaning:
      'More than 10 tool calls from one server or user were refused or failed within a minute.',
    falsePositives: 'A broken tool, a used-up quota or a user declining permission requests.',
    check: 'Look at the last result and the tool name.',
    escalate:
      'When calls were blocked by the safety rules. Someone may be testing what gets through.',
  },
  'tool-call-spike': {
    watcher: 'mcp',
    title: 'An unusual number of tool calls',
    meaning: 'More than 60 tool calls came from one server or one user within a minute.',
    falsePositives: 'An automated task or an AI agent working through a long job.',
    check: 'Look at which tool was called and by whom.',
    escalate: 'When it keeps going, costs money or touches data the user should not need.',
  },
  'mcp-server-registered': {
    watcher: 'mcp',
    title: 'A tool server was added',
    meaning: 'A user connected a new tool server. This is recorded for information.',
    falsePositives: 'None. This is normal activity.',
    check: 'Nothing, unless a related alert appears.',
    escalate: 'Only together with a suspicious server alert.',
  },
};
