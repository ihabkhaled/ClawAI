/** The caller identity this module trusts once a bearer token has been verified. */
export type AuthenticatedUser = {
  id: string;
  email?: string;
  role: string;
};
