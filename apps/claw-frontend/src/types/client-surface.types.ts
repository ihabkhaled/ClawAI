import type { ClientSurface } from '@claw/shared-types';

import type { TranslateFunction } from '@/types/i18n.types';

/** The `clientSurface.*` strings, one set per locale. */
export type ClientSurfaceLocaleTranslation = {
  labels: Record<ClientSurface, string>;
  onlineOn: string;
  anyApp: string;
  filterLabel: string;
  summaryByApp: string;
  detailApps: string;
  detailAppsNone: string;
  detailAppLastSeen: string;
  detailAppOnline: string;
  splitHeading: string;
  splitDescription: string;
  splitAgentShare: string;
  splitColApp: string;
  splitColRequests: string;
  splitColInput: string;
  splitColOutput: string;
  splitColCost: string;
  splitUnknownNote: string;
  splitEmpty: string;
  splitError: string;
  myHeading: string;
  myDescription: string;
};

/** One app's last activity, as the admin user endpoints send it. */
export type ClientPresence = {
  client: ClientSurface;
  lastSeenAt: string;
};

/** One row of a usage split. `costMicroUsd` is absent where cost is not shown (the user's own page). */
export type ClientSplitLine = {
  client: ClientSurface;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd?: string;
};

export type CodingAgentShare = {
  agentRequests: number;
  totalRequests: number;
  percent: number;
};

export type ClientSplitTableProps = {
  /** Absent from an auth-service older than this build: shown as nothing recorded. */
  lines: readonly ClientSplitLine[] | undefined;
  t: TranslateFunction;
  locale: string;
};

export type ClientBadgesProps = {
  /** Absent from an auth-service older than this build: no badges. */
  clients: readonly ClientSurface[] | undefined;
  t: TranslateFunction;
};

export type UserClientPresenceListProps = {
  presence: readonly ClientPresence[];
  locale: string;
  t: TranslateFunction;
};

export type ClientSplitCardProps = {
  /** Set on a provider's detail page, whose provider is in the path, not in the filters. */
  provider: string | null;
  t: TranslateFunction;
};

export type UseObservabilityClientsReturn = {
  lines: readonly ClientSplitLine[] | null;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
};

/** The parts of `GET /auth/me/usage/breakdown` the user's own page shows. */
export type MyUsageByClientResponse = {
  from: string;
  to: string;
  byClient: Array<{
    client: ClientSurface;
    requests: number;
    inputTokens: number;
    outputTokens: number;
  }>;
};

export type UseMyUsageByClientReturn = UseObservabilityClientsReturn;

export type MyUsageByClientCardProps = {
  usage: UseMyUsageByClientReturn;
  t: TranslateFunction;
  locale: string;
};
