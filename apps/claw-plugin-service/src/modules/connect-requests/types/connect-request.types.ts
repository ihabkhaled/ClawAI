import type { AuthKind } from '../../../common/enums/auth-kind.enum';
import type { ConnectNextStep } from '../../../common/enums/connect-state.enum';
import type { ConnectRequestState } from '../../../common/enums/connect-request-status.enum';

/** One row of plugin_connect_requests. */
export type ConnectRequestRow = {
  id: string;
  userId: string;
  slug: string;
  conversationId: string;
  messageId: string | null;
  surface: string;
  reason: string;
  status: ConnectRequestState;
  installId: string | null;
  neverSuggest: boolean;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  pendingKey: string | null;
};

export type OpenConnectInput = {
  userId: string;
  slug: string;
  conversationId: string;
  messageId: string | null;
  surface: string;
  reason: string;
  expiresAt: Date;
};

export type DecideConnectInput = {
  id: string;
  userId: string;
  now: Date;
  status: ConnectRequestState;
  installId?: string | undefined;
  neverSuggest?: boolean | undefined;
};

/** A platform a user could be offered: name and one line only, never tools or addresses. */
export type PlatformCandidate = {
  slug: string;
  name: string;
  summary: string;
  iconKey: string;
  category: string;
  authKind: AuthKind;
  connected: boolean;
  /** Set when connected: the install the tools resolve from. */
  installId?: string | undefined;
};

export type PlatformCandidatesView = {
  candidates: PlatformCandidate[];
  /** `connections.maxPlatformsPerTurn`: how many platforms' tools one turn may offer. */
  maxPerTurn: number;
  /** `connections.requestTtlMinutes`, in ms, so chat-service can bound its wait. */
  requestTtlMs: number;
};

/** What the web card and the stream frame need; never a token, address or model text. */
export type ConnectRequestView = {
  id: string;
  slug: string;
  name: string;
  iconKey: string;
  authKind: AuthKind;
  conversationId: string;
  messageId: string | null;
  reason: string;
  status: ConnectRequestState;
  installId: string | null;
  neverSuggest: boolean;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  options: { connect: boolean; notNow: boolean; neverSuggest: boolean };
};

export type ConnectDecisionView = {
  state: ConnectRequestState;
  nextStep: ConnectNextStep;
  request: ConnectRequestView;
  installId?: string | undefined;
  authorizeUrl?: string | undefined;
};

/** The internal create answer: a view when a card is needed, none when the user is already connected. */
export type ConnectCreateView = {
  state: ConnectRequestState;
  request: ConnectRequestView | null;
  installId?: string | undefined;
};

/** A catalog entry as the connect flow reads it. */
export type PlatformEntryRecord = {
  id: string;
  slug: string;
  category: string;
  iconKey: string;
  translations: unknown;
  allowedPlanSlugs: string[];
  currentVersionId: string | null;
  manifest: unknown;
};

/** One install of the user, with whether a credential is stored. */
export type PlatformInstallRecord = {
  id: string;
  slug: string;
  enabled: boolean;
  hasCredential: boolean;
};

export type SignInStart = {
  authorizeUrl: string;
  cookie: { name: string; value: string; maxAgeMs: number };
};

/** What the connect flow needs from an entry's manifest and translations. */
export type EntryFacts = {
  name: string;
  summary: string;
  authKind: AuthKind;
  /** OAuth entries only: the manifest carries a public client id or says to use discovery. */
  selfServe: boolean;
};

/** A plugin_connect_requests row as the database returns it (status still a string). */
export type ConnectRowDb = Omit<ConnectRequestRow, 'status'> & { status: string };

/**
 * How often and for how long the browser asks about an open card, and how long a finished card or the
 * "connected" tab stays. The browser takes these from the server (connections.poll*, lingerMs, closeDelayMs).
 */
export type ConnectClientTiming = {
  pollFastMs: number;
  pollSlowMs: number;
  pollFastWindowMs: number;
  pollMaxMs: number;
  lingerMs: number;
  closeDelayMs: number;
};

/** The `connections.*` admin settings, read once per call. */
export type ConnectSettings = {
  autoSuggest: boolean;
  requestTtlMs: number;
  maxPlatformsPerTurn: number;
  maxCandidates: number;
  /** Pause between two database reads of one internal wait. */
  waitPollMs: number;
  /** How long the catalog part of the candidate list is kept. */
  catalogCacheMs: number;
  clientTiming: ConnectClientTiming;
};

/** A catalog entry row as selected by the platforms repository. */
export type EntryDb = {
  id: string;
  slug: string;
  category: string;
  iconKey: string;
  translations: unknown;
  allowedPlanSlugs: string[];
  currentVersionId: string | null;
  versions: Array<{ id: string; manifest: unknown }>;
};

/** What the Connect choice did: the next step, the install, and the sign-in start when there is one. */
export type ConnectBegin = {
  nextStep: ConnectNextStep;
  installId: string;
  signIn?: SignInStart | undefined;
};
