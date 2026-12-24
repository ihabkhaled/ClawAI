import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { PLATFORM_BEARER_HEADER } from '../constants/platform-seed-auth.constants';
import { type CuratedAuthBody } from '../dto/curation.dto';
import {
  PlatformAppMode,
  type PlatformSeed,
  type PlatformSignIn,
} from '../types/platform-seed.types';

/** The manifest auth block of a platform seed. No client id is ever written here: apps live in the admin app table. */
export function platformSeedAuth(signIn: PlatformSignIn): CuratedAuthBody {
  switch (signIn.kind) {
    case 'none':
      return { kind: AuthKind.NONE };
    case 'bearer':
      return { kind: AuthKind.BEARER_TOKEN, headerName: PLATFORM_BEARER_HEADER };
    case 'header':
      return { kind: AuthKind.API_KEY, headerName: signIn.headerName };
    case 'oauth-discovery':
      return {
        kind: AuthKind.OAUTH2_PKCE,
        oauth: { discovery: true, scopes: [...(signIn.scopes ?? [])] },
      };
    case 'oauth-app': {
      const scopes = [...(signIn.scopes ?? [])];
      return signIn.authorizeUrl !== undefined && signIn.tokenUrl !== undefined
        ? {
            kind: AuthKind.OAUTH2_PKCE,
            oauth: { authorizeUrl: signIn.authorizeUrl, tokenUrl: signIn.tokenUrl, scopes },
          }
        : { kind: AuthKind.OAUTH2_PKCE, oauth: { discovery: true, scopes } };
    }
  }
}

/** What has to exist before a user can connect: nothing, an admin app, or a server that registers clients itself. */
export function platformAppMode(signIn: PlatformSignIn): PlatformAppMode {
  switch (signIn.kind) {
    case 'oauth-app':
      return PlatformAppMode.ADMIN_APP;
    case 'oauth-discovery':
      return PlatformAppMode.DISCOVERY;
    default:
      return PlatformAppMode.NONE;
  }
}

/** A person-facing line for the "how to connect" part of the description. English; other locales fall back. */
export function platformSignInSentence(signIn: PlatformSignIn): string {
  switch (signIn.kind) {
    case 'none':
      return 'Public: no sign-in is needed.';
    case 'bearer':
    case 'header':
      return 'You paste your own access token once; it is stored sealed and never shown again.';
    default:
      return 'You sign in with your own account in the provider page; ClawAI never sees your password.';
  }
}

export function platformSeedDescription(seed: PlatformSeed): string {
  return `${seed.summary} ${platformSignInSentence(seed.signIn)} Actions that change anything are asked about before they run.`;
}

/** The admin note of a seeded draft: where the address was read and what is left to do. Contains no secret. */
export function platformSeedNote(seed: PlatformSeed): string {
  return `Source: ${seed.sourceUrl} (read ${seed.checkedOn}). Sign-in: ${seed.signIn.kind}. Verify the tools with "Check and publish all ready platforms" or Preview tools, then publish.`;
}
