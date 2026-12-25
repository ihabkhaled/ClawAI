import type { PluginAuthKind } from '@/enums/plugin-auth-kind.enum';
import type {
  PluginConnectChoice,
  PluginConnectNextStep,
  PluginConnectPhase,
  PluginConnectStatus,
} from '@/enums/plugin-connect-request.enum';

import type { PluginsTranslate } from './plugins.types';

/** Which answers the server allows on the card. A missing field reads as allowed. */
export type PluginConnectOptions = {
  notNow?: boolean;
  neverSuggest?: boolean;
};

/**
 * One open "connect first" question, as `GET /plugins/connect-requests` returns it. `reason` is a
 * code, never model text: the card turns it into a sentence in the user's language.
 */
export type PluginConnectRequestView = {
  id: string;
  slug: string;
  name: string;
  iconKey: string;
  authKind: PluginAuthKind;
  reason: string;
  status: PluginConnectStatus;
  conversationId: string | null;
  messageId: string | null;
  expiresAt: string;
  options?: PluginConnectOptions;
};

/** The admin timings of the card, as `GET /plugins/connect-requests/timing` returns them (milliseconds). */
export type PluginConnectTiming = {
  pollFastMs: number;
  pollSlowMs: number;
  pollFastWindowMs: number;
  pollMaxMs: number;
  lingerMs: number;
  closeDelayMs: number;
};

export type PluginConnectDecisionBody = { choice: PluginConnectChoice };

/** The answer to a decision. `authorizeUrl` is present while a sign-in is still needed. */
export type PluginConnectDecisionView = {
  state: PluginConnectStatus;
  nextStep?: PluginConnectNextStep;
  installId?: string;
  authorizeUrl?: string;
};

/** What the card knows locally once the user pressed Connect. */
export type PluginConnectSession = {
  request: PluginConnectRequestView;
  phase: PluginConnectPhase;
  authorizeUrl: string | null;
  failed: boolean;
};

export type PluginConnectSessions = Record<string, PluginConnectSession>;

/** One card to draw: the server's question plus the local sign-in progress. */
export type PluginConnectCardState = {
  request: PluginConnectRequestView;
  phase: PluginConnectPhase;
  authorizeUrl: string | null;
  failed: boolean;
};

export type PluginConnectCardProps = {
  card: PluginConnectCardState;
  busy: boolean;
  onConnect: (request: PluginConnectRequestView, signInWindow: Window | null) => void;
  onDecline: (id: string, choice: PluginConnectChoice) => void;
  onExpired: () => void;
};

export type UsePluginConnectCardArgs = {
  card: PluginConnectCardState;
  onConnect: (request: PluginConnectRequestView, signInWindow: Window | null) => void;
  onDecline: (id: string, choice: PluginConnectChoice) => void;
  onExpired: () => void;
};

export type PluginConnectActionsProps = {
  card: PluginConnectCardState;
  busy: boolean;
  remaining: number;
  declineRef: React.RefObject<HTMLButtonElement | null>;
  onConnect: () => void;
  onNotNow: () => void;
  onNeverSuggest: () => void;
};

export type PluginPromptsHostProps = {
  /** The conversation the cards belong to; null while a new run has no thread yet. */
  conversationId: string | null;
};

export type PluginPromptListProps = { conversationId: string };

export type UsePluginConnectPromptsArgs = { conversationId: string };

export type PluginConnectTranslateProps = { t: PluginsTranslate };

export type PluginConnectProgressProps = {
  phase: PluginConnectPhase;
  name: string;
  authorizeUrl: string | null;
  busy: boolean;
  onNotNow: () => void;
};
