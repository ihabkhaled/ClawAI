import { type ClientSurface } from '@claw/shared-types';

import { type User } from '../../../generated/prisma';
import {
  type PresenceFilter,
  type PresenceState,
  type SortOrder,
  type UserRole,
  type UserStatus,
} from '../../../common/enums';

export interface PasswordPolicyResult {
  valid: boolean;
  errors: string[];
}

/**
 * `GET /internal/users/:id/speech-preferences` — what chat-service needs to
 * read a reply aloud in the user's voice. Nothing else of the profile.
 */
export type UserSpeechPreferences = {
  ttsVoice: string | null;
};

/**
 * `GET /internal/users/:id/identity` — the display name audit-service snapshots
 * onto a feedback ticket so triage can read who wrote it without a lookup later.
 */
export type UserIdentity = {
  firstName: string | null;
  lastName: string | null;
};

/**
 * `POST /internal/users/public-profiles` and `GET /internal/users/by-username/:username` - the only
 * part of a profile another service may show to other people (threads-service comments). Never an
 * email, phone, role or status.
 */
/** The columns the public-profile lookups read: a name and an id, nothing private. */
export type PublicProfileSource = {
  id: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
};

/** What decides whether an account may hold a credential (ADR-269). */
export type AccountStandingRow = {
  id: string;
  status: string;
  bannedAt: Date | null;
  bannedUntil: Date | null;
};

export type PublicProfile = {
  id: string;
  username: string;
  /** First and last name when set, otherwise the username. */
  displayName: string;
};

export interface SafeUser {
  id: string;
  email: string;
  username: string;
  role: string;
  status: string;
  isSuperAdmin: boolean;
  emailVerifiedAt: Date | null;
  mustChangePassword: boolean;
  languagePreference: string;
  appearancePreference: string;
  // Display currency. Presentation state - it never affects an entitlement,
  // a charge or an invoice.
  currencyPreferenceMode: string;
  preferredCountryCode: string | null;
  preferredCurrencyCode: string | null;
  // "Read aloud" voice; null = each provider's default.
  ttsVoice: string | null;
  // What a used-up credit model does: FALLBACK (default) or STOP (ADR-161).
  creditFallbackMode: string;
  activePlanId: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * What the ADMIN user endpoints return: a SafeUser plus personal and operational
 * fields no self-service response may carry (registration IP, presence, ban).
 * Ban fields describe the EFFECTIVE state: an expired timed ban reads as not banned.
 */
export interface AdminUser extends SafeUser {
  /** The assigned role row. It differs from the `role` enum for a custom role (enum USER). */
  roleId: string | null;
  registrationIp: string | null;
  registrationCountryCode: string | null;
  lastSeenAt: Date | null;
  presence: PresenceState;
  /** The apps this account is online on right now, most recent first. */
  onlineClients: ClientSurface[];
  /** Every app this account has been seen on, most recent first. */
  clientPresence: ClientPresenceView[];
  isBanned: boolean;
  banPermanent: boolean;
  bannedAt: Date | null;
  bannedUntil: Date | null;
  banReason: string | null;
  bannedByUserId: string | null;
}

export type ClientPresenceView = {
  client: ClientSurface;
  lastSeenAt: Date;
};

/** A user row read together with its per-app presence. */
export type UserWithPresence = User & {
  clientPresences?: Array<{ client: string; lastSeenAt: Date }>;
};

export interface PresenceSummary {
  onlineNow: number;
  active24h: number;
  bannedNow: number;
  /** Accounts online now per app. One account can count on several apps. */
  onlineByClient: Record<ClientSurface, number>;
}

export interface UpdateUserData {
  email?: string;
  username?: string;
  role?: UserRole;
  status?: UserStatus;
  planId?: string;
  verification?: 'VERIFIED' | 'UNVERIFIED';
  passwordHash?: string;
  mustChangePassword?: boolean;
  emailVerifiedAt?: Date | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  bannedAt?: Date | null;
  bannedUntil?: Date | null;
  banReason?: string | null;
  bannedByUserId?: string | null;
}

export interface UserFilters {
  search?: string;
  role?: UserRole;
  status?: UserStatus;
  planId?: string;
  verification?: 'VERIFIED' | 'UNVERIFIED';
  presence?: PresenceFilter;
  /** Only accounts online on this app right now. */
  client?: ClientSurface;
  /** true: only accounts with an active ban right now. */
  banned?: boolean;
}

export interface ListUsersQuery {
  page: number;
  limit: number;
  search?: string;
  role?: UserRole;
  status?: UserStatus;
  sortBy: string;
  sortOrder: SortOrder;
}
