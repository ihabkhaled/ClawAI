/** auth-service `POST /internal/users/blocked`. */
export type BlockedAccountsResponse = {
  blocked: string[];
};

/** What one account's revocation closed. */
export type RevokedCredentials = {
  devices: Array<{ id: string; tokenClass: string }>;
  sessions: number;
  runners: number;
};
