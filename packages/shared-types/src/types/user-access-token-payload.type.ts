import { type ClientSurface, type UserRole } from '../enums';

export interface UserAccessTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  tokenKind: 'user';
  sessionId: string;
  /** Analytics only (see ClientSurface). Absent on an older token: read it as UNKNOWN. */
  clientSurface?: ClientSurface;
  iat?: number;
  exp?: number;
}
