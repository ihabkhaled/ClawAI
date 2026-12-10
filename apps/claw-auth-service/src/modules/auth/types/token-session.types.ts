import type { SessionClientKind } from '../../../generated/prisma';
import type { SessionOrigin } from './session.types';

export interface SessionClient {
  kind: SessionClientKind;
  name?: string;
  /** "Remember me": false makes a short, browser-session login. Absent means true. */
  persistent?: boolean;
  /** Where this login came from; absent means unknown (device and VS Code sign-in paths that have no request). */
  origin?: SessionOrigin;
}

/** What a new session row copies from its login or from the family it joins. */
export interface SessionSeed {
  familyId: string;
  clientKind: SessionClientKind;
  clientName?: string;
  persistent: boolean;
  origin: SessionOrigin;
}

export interface TokenSessionUser {
  id: string;
  email: string;
  role: string;
  status: string;
  mustChangePassword: boolean;
  /** Admin ban columns (ADR-200); absent or null = not banned. */
  bannedAt?: Date | null;
  bannedUntil?: Date | null;
  /** With `bannedByUserId`, tells an automatic suspension from an administrator's ban (ADR-233). */
  banReason?: string | null;
  bannedByUserId?: string | null;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  tokenType: 'Bearer';
}

/** The login a browser sign-out ended. */
export interface EndedSession {
  userId: string;
  clientKind: SessionClientKind;
}
