import type { EmailChangeStage } from '@/enums/email-change-stage.enum';
import type { UserLanguagePreference } from '@/enums/user-language-preference.enum';
import type { UserRole } from '@/enums/user-role.enum';
import type { RegisterFormValues } from '@/lib/validation/register.schema';
import type { BotCheckPayload, DevicePayload } from '@/types/bot-check.types';

import type { UserProfile } from './user.types';

export interface LoginRequest {
  email: string;
  password: string;
  /** "Remember me". false ends the session when the browser closes (ADR-106). */
  rememberMe?: boolean;
  /** Sent only after the server answered 428 BOT_CHECK_REQUIRED (then once with checks). */
  botCheck?: BotCheckPayload;
  /** Always sent when the browser could compute it (anti-abuse, 2026-11-27). */
  device?: DevicePayload;
}

export interface RegisterRequest {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
  // The language the user is signing up IN. Sent so the very first email they
  // receive — the one that decides whether they can sign in at all — arrives
  // in that language instead of English. There is no session yet for the
  // backend to read a preference from, so the client has to say.
  languagePreference?: UserLanguagePreference;
  /** Proof of work plus Turnstile / reCAPTCHA tokens when configured. Sign-up always needs pow. */
  botCheck?: BotCheckPayload;
  /** Device fingerprint + device id. Without it the account gets no free trial. */
  device?: DevicePayload;
}

/** The web app gets an access token only: its refresh token is an HttpOnly cookie (ADR-279). */
export type TokenPair = {
  accessToken: string;
};

export type LoginResponse = {
  tokens: TokenPair;
  user: UserProfile;
};

export type RegisterResponse = {
  user: UserProfile;
  verificationRequired: true;
  // false: the account exists but the confirmation email could not be sent.
  // Optional so a response from an older auth-service still type-checks.
  verificationEmailSent?: boolean;
};

export type RefreshResponse = {
  tokens: TokenPair;
};

export type RequestPasswordResetRequest = {
  email: string;
};

export type RequestPasswordResetResponse = {
  accepted: boolean;
  /**
   * Seconds before another request for this address will send anything.
   *
   * Present on every response, including one that did send. The forgot-password
   * screen does not render it — it replaces the form with an address-neutral
   * success card, so there is nothing left to spam — but the field is part of
   * the contract and is what the backend rate limit reports.
   */
  retryAfterSeconds: number;
};

export type ConfirmPasswordResetRequest = {
  token: string;
  password: string;
};

export type ConfirmPasswordResetResponse = {
  reset: boolean;
};

export type UpdateOwnProfileRequest = {
  currentPassword: string;
  username?: string;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
};

export type DeleteOwnAccountRequest = {
  currentPassword: string;
};

export type AdminUserUpdateRequest = {
  username?: string;
  firstName?: string | null;
  lastName?: string | null;
  /** E.164-ish; null clears it. */
  phone?: string | null;
  /** At most one of the two, and only when the role changes (it ends the user's sessions). */
  role?: UserRole;
  roleId?: string;
};

/**
 * Body for `POST /users`, the administrator create-user endpoint.
 *
 * The account is born ACTIVE and email-verified — an administrator vouching for
 * the address is the verification — and `mustChangePassword` is set server-side,
 * so the password an administrator types here never becomes the standing one.
 */
export type AdminCreateUserRequest = {
  email: string;
  username: string;
  firstName?: string;
  lastName?: string;
  password: string;
  /** Exactly one of the two. */
  role?: string;
  roleId?: string;
};

export type AdminUserUpdateMutationVariables = {
  userId: string;
  data: AdminUserUpdateRequest;
};

export type RequestEmailChangeRequest = {
  currentPassword: string;
  newEmail: string;
};

export type RequestEmailChangeResponse = {
  requestId: string;
  expiresAt: string;
};

export type ConfirmOldEmailOtpRequest = {
  requestId: string;
  otp: string;
};

export type ConfirmOldEmailOtpResponse = {
  pendingEmailSent: boolean;
};

export type ResendEmailChangeOtpRequest = {
  requestId: string;
};

export type ResendEmailChangeOtpResponse = {
  accepted: true;
};

export type CancelEmailChangeRequest = {
  requestId: string;
};

export type EmailChangePendingState = {
  requestId: string;
  stage: EmailChangeStage;
  maskedNewEmail: string;
  expiresAt: string;
};

export type ConfirmEmailChangeRequest = {
  token: string;
};

export type ConfirmEmailChangeResponse = {
  changed: boolean;
};

export interface AuthState {
  accessToken: string | null;
  user: UserProfile | null;
  isAuthenticated: boolean;
}

/** Locale keys for one email-verification outcome. */
export type EmailVerificationCopyKeys = {
  titleKey: string;
  bodyKey: string;
};

/**
 * The i18n keys for one login failure, plus whether the user can do anything
 * about it. `actionKey` is non-null only for a recoverable failure — an
 * unverified address — because offering a button that cannot help is worse
 * than offering none.
 */
/** The register-form fields the API can report a problem against. */
export type RegisterServerField = Exclude<keyof RegisterFormValues, 'confirmPassword'>;

/** The parts of a failed sign-up response the classifier reads. */
export type SignupErrorShape = {
  code: string | null;
  status: number | null;
  errors: Record<string, unknown> | null;
  requestId: string | null;
};

/** One server-reported field problem, already mapped to an i18n key. */
export type SignupFieldError = {
  field: RegisterServerField;
  messageKey: string;
};

/**
 * The i18n keys for one sign-up failure, plus which ways out it offers.
 * The backend message is never shown (rule 43 §2).
 */
export type SignupFailureCopy = {
  titleKey: string;
  descriptionKey: string;
  /** Interpolation for `descriptionKey`, e.g. `{ minutes }` for a 429. */
  descriptionParams?: Record<string, number>;
  /** A taken address: offer sign-in and password reset. */
  offersSignIn: boolean;
  /** A server fault: show the request reference so support can find it. */
  showsRequestId: boolean;
};

/** One live password rule shown under the field while the user types. */
export type PasswordRule = {
  id: string;
  labelKey: string;
  pattern: RegExp;
};

export type PasswordRuleState = {
  id: string;
  labelKey: string;
  isMet: boolean;
};

/** What an ACCOUNT_BANNED reply says about the ban. `until` is ISO-8601, null for a lifetime ban. */
export type LoginBanInfo = {
  permanent: boolean;
  until: string | null;
  /** An automatic, temporary suspension (ADR-233), not an administrator's ban. Absent otherwise. */
  autoSuspended?: boolean;
};

export type LoginFailureCopy = {
  titleKey: string;
  descriptionKey: string;
  /** Interpolation for `descriptionKey`, e.g. `{ minutes }` for a 429. */
  descriptionParams?: Record<string, number | string>;
  actionKey: string | null;
  isRecoverable: boolean;
};

/**
 * Copy for one email-verification outcome, expanded from the original
 * title+body pair. The page it drives is the first thing a new user sees after
 * clicking a link in their inbox, and a heading plus one sentence left them
 * with nowhere to go — hence the explicit next step and the secondary route
 * out for the failure case.
 */
export type EmailVerificationPanelCopy = {
  titleKey: string;
  bodyKey: string;
  /** What happens now, in plain terms. */
  detailKey: string;
  primaryActionKey: string;
  /** A second way out, for an outcome where the first one may not apply. */
  secondaryActionKey: string | null;
};

/**
 * The answer to a confirmation-email resend request.
 *
 * `accepted` is always true and carries no information — the endpoint answers
 * identically for an address with a pending account, an already-verified one,
 * and one that has never been seen (ADR-096). `retryAfterSeconds` is present on
 * EVERY response, not only when rate-limited, for the same reason: a field that
 * appears in one case only is itself a signal.
 */
export type ResendVerificationResponse = {
  accepted: true;
  retryAfterSeconds: number;
};
