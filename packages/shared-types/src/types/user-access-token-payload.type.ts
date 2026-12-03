import { type ClientSurface, type UserRole } from '../enums';

export interface UserAccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  tokenKind: 'user';
  sessionId: string;
  /** Analytics only (see ClientSurface). Absent on an older token: read it as UNKNOWN. */
  clientSurface?: ClientSurface;
  /** Present and true only while the account has to change its password (ADR-265). */
  mustChangePassword?: boolean;
  iat?: number;
  exp?: number;
}
