import type { ClientSurface } from '@claw/shared-types';

import {
  CLIENT_SURFACE_LABEL_KEYS,
  CLIENT_SURFACE_ORDER,
  CODING_AGENT_SURFACES,
} from '@/constants/client-surface.constants';
import type { CodingAgentShare } from '@/types/client-surface.types';
import type { TranslateFunction } from '@/types/i18n.types';

/** How much of a split came from the coding agent (VS Code plus command line). */
export function codingAgentShare(
  lines: ReadonlyArray<{ client: ClientSurface; requests: number }>,
): CodingAgentShare {
  let agentRequests = 0;
  let totalRequests = 0;
  for (const line of lines) {
    totalRequests += line.requests;
    if (CODING_AGENT_SURFACES.includes(line.client)) {
      agentRequests += line.requests;
    }
  }
  const percent = totalRequests === 0 ? 0 : Math.round((agentRequests / totalRequests) * 100);
  return { agentRequests, totalRequests, percent };
}

export function clientSurfaceLabel(client: ClientSurface, t: TranslateFunction): string {
  return t(CLIENT_SURFACE_LABEL_KEYS[client]);
}

export function formatClientNames(clients: readonly ClientSurface[], t: TranslateFunction): string {
  return clients.map((client) => clientSurfaceLabel(client, t)).join(', ');
}

/** The users-list app filter: '' (no filter) or anything unrecognised sends nothing. */
export function toClientFilter(value: string): ClientSurface | undefined {
  return CLIENT_SURFACE_ORDER.find((client) => client === value);
}
