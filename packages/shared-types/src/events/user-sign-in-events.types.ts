import type { ClientSurface } from '../enums';
import type { BaseEventPayload } from './event-payloads.type';

/** `user.login`: published by every sign-in (password, VS Code code exchange). */
export interface UserLoginPayload extends BaseEventPayload {
  userId: string;
  email: string;
  ipAddress?: string;
  userAgent?: string;
  /** Which app signed in (analytics only, see ClientSurface). */
  client?: ClientSurface;
}

/** `user.logout`. */
export interface UserLogoutPayload extends BaseEventPayload {
  userId: string;
  /** Which app signed out (analytics only, see ClientSurface). */
  client?: ClientSurface;
}
