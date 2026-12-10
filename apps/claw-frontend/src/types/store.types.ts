import type { UserProfile } from './user.types';

export type AuthStoreState = {
  /**
   * Memory only (ADR-279). Never written to storage: after a reload a new one comes from the refresh
   * cookie, which no script can read.
   */
  accessToken: string | null;
  user: UserProfile | null;
  isAuthenticated: boolean;
  /** "Remember me". false ends the session when the browser closes (ADR-106). */
  persistent: boolean;
  /** When this browser signed in. Tells the login a token belongs to apart from a newer one. */
  signedInAt: number | null;
};

/** What storage holds, shared by every tab. No token. */
export type PersistedAuthState = Omit<AuthStoreState, 'accessToken'>;

/** The session fields every tab shares through storage. */
export type StoredSession = Omit<PersistedAuthState, 'user'>;

export type AuthStoreActions = {
  setAuth: (data: { accessToken: string; user: UserProfile; persistent: boolean }) => void;
  setUser: (user: UserProfile) => void;
  setAccessToken: (accessToken: string, signedInAt: number | null) => void;
  clearAuth: () => void;
};

export type SidebarStoreState = {
  isOpen: boolean;
};

export type SidebarStoreActions = {
  open: () => void;
  close: () => void;
  toggle: () => void;
};

export type FeedbackDialogStore = {
  isOpen: boolean;
  returnFocusTo: Element | null;
  openFeedback: () => void;
  setFeedbackOpen: (open: boolean) => void;
};
