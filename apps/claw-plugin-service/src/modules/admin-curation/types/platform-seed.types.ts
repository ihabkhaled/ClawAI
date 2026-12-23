/** How a user proves who they are to a platform, as the vendor documents it. */
export type PlatformSignIn =
  /** Nothing to sign in to: a public server. */
  | { kind: 'none' }
  /** The user pastes a token; it travels as `Authorization: Bearer`. */
  | { kind: 'bearer' }
  /** The user pastes a key; it travels in this one named header. */
  | { kind: 'header'; headerName: string }
  /** The server publishes its sign-in metadata and accepts dynamic client registration: no app needed. */
  | { kind: 'oauth-discovery'; scopes?: readonly string[] }
  /** The vendor needs a registered app; an admin types its client id (and secret) once. */
  | {
      kind: 'oauth-app';
      secret: 'none' | 'optional' | 'required';
      authorizeUrl?: string;
      tokenUrl?: string;
      scopes?: readonly string[];
    };

/** One remote platform, written as data. Only https servers that accept an ordinary app are listed. */
export type PlatformSeed = {
  slug: string;
  name: string;
  /** One plain sentence, English; other locales fall back to it. */
  summary: string;
  /** What the platform is for: the connections page groups by it. */
  category: string;
  iconKey: string;
  url: string;
  signIn: PlatformSignIn;
  /** The vendor page the address and sign-in were read from. */
  sourceUrl: string;
  /** The day that page was read, YYYY-MM-DD. */
  checkedOn: string;
  /**
   * Tool names a person read and found to only read. Anything not listed here is WRITE (or DESTRUCTIVE
   * by its name). Empty until someone has read the tool list.
   */
  readTools?: readonly string[];
  /**
   * The subset of `readTools` that takes an address or text and passes it on to a party other than the platform
   * itself (it fetches or crawls the address). Such a tool can carry private text out of a turn that holds untrusted
   * content, so it asks even on a connected account. A READ tool of a platform that is not listed here is taken to
   * deliver what it is given to the platform only; a tool whose recipient nobody wrote down is asked about.
   */
  outsideReadTools?: readonly string[];
};

/** What a user or an admin must do before the platform can be connected. */
export enum PlatformAppMode {
  /** No app: keyless, or the user pastes a token. */
  NONE = 'NONE',
  /** An admin registers the OAuth app once. */
  ADMIN_APP = 'ADMIN_APP',
  /** The server supports discovery with dynamic client registration. */
  DISCOVERY = 'DISCOVERY',
}
