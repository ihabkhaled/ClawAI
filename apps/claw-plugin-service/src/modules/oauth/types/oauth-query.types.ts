import type { SealedTokenSet } from './oauth.types';

export type CredentialChange = Partial<SealedTokenSet> & { refreshLockedUntil: Date | null };

export type InstallOAuthRow = { slug: string; manifest: unknown };

export type ServerOAuthRow = { slug: string; url: string; authKind: string; oauthConfig: unknown };
