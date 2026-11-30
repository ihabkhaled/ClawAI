import { ClientSurface } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { codingAgentShare, formatClientNames } from '@/utilities/client-surface.utility';

const t = (key: string): string => key;

describe('client surface utilities', () => {
  it('counts VS Code and the command line as the coding agent', () => {
    expect(
      codingAgentShare([
        { client: ClientSurface.WEB, requests: 6 },
        { client: ClientSurface.VSCODE, requests: 3 },
        { client: ClientSurface.CLI, requests: 1 },
        { client: ClientSurface.UNKNOWN, requests: 10 },
      ]),
    ).toEqual({ agentRequests: 4, totalRequests: 20, percent: 20 });
  });

  it('answers zero, not a division error, when nothing was recorded', () => {
    expect(codingAgentShare([])).toEqual({ agentRequests: 0, totalRequests: 0, percent: 0 });
  });

  it('names the apps in order', () => {
    expect(formatClientNames([ClientSurface.VSCODE, ClientSurface.WEB], t)).toBe(
      'clientSurface.labels.VSCODE, clientSurface.labels.WEB',
    );
  });
});
