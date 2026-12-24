/** How the token endpoint wants the client to prove itself (RFC 6749 section 2.3, RFC 7591). */
export enum OAuthTokenAuthMethod {
  CLIENT_SECRET_POST = 'CLIENT_SECRET_POST',
  CLIENT_SECRET_BASIC = 'CLIENT_SECRET_BASIC',
  NONE = 'NONE',
}
