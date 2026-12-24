import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { PLATFORM_SEED_BY_SLUG } from '../../admin-curation/constants/platform-seeds';
import { PlatformAppMode } from '../../admin-curation/types/platform-seed.types';
import { platformAppMode } from '../../admin-curation/utilities/platform-seed-auth.utility';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';

/**
 * What has to exist before a user can connect this platform. The seed decides when there is one (a seeded
 * platform that needs an admin app is stored with `discovery: true` and no written addresses, so its manifest
 * alone would wrongly read as "needs no app"); otherwise the manifest does.
 */
export function platformAppModeOf(slug: string, manifest: PluginManifest): PlatformAppMode {
  const seed = PLATFORM_SEED_BY_SLUG.get(slug);
  if (seed !== undefined) return platformAppMode(seed.signIn);
  if (manifest.auth.kind !== AuthKind.OAUTH2_PKCE) return PlatformAppMode.NONE;
  return manifest.auth.oauth.discovery === true
    ? PlatformAppMode.DISCOVERY
    : PlatformAppMode.ADMIN_APP;
}
