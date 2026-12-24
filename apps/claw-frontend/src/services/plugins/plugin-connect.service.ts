import type { PluginInstallView } from '@claw/shared-types';

import {
  PLUGIN_ALREADY_INSTALLED_CODE,
  PLUGIN_OAUTH_NOT_SUPPORTED_CODE,
} from '@/constants/plugin-connect.constants';
import { PluginConnectStartKind } from '@/enums/plugin-connect-start-kind.enum';
import { PluginOAuthTargetKind } from '@/enums/plugin-oauth-target-kind.enum';
import { pluginInstallsRepository } from '@/repositories/plugins/plugin-installs.repository';
import { pluginOAuthRepository } from '@/repositories/plugins/plugin-oauth.repository';
import { ApiClientError } from '@/services/shared/api-client';
import type { PluginConnectStart } from '@/types/plugin-connections.types';

function hasCode(error: unknown, code: string): boolean {
  return error instanceof ApiClientError && error.code === code;
}

/** The user's install of a platform: made now, or found when it was already there. */
async function installOrFind(slug: string): Promise<PluginInstallView | undefined> {
  try {
    return await pluginInstallsRepository.install({ slug });
  } catch (error) {
    if (!hasCode(error, PLUGIN_ALREADY_INSTALLED_CODE)) {
      throw error;
    }
    const installs = await pluginInstallsRepository.list();
    return installs.find((install) => install.slug === slug);
  }
}

/**
 * Connect from the connections page: install the platform if needed, then ask for the provider's
 * sign-in address. A platform that signs in another way is sent to its own page. The address is
 * the server's; the browser never builds one.
 */
export async function startPlatformConnection(slug: string): Promise<PluginConnectStart> {
  const install = await installOrFind(slug);
  if (install === undefined) {
    return { kind: PluginConnectStartKind.OpenDetails };
  }
  try {
    const { authorizeUrl } = await pluginOAuthRepository.start({
      kind: PluginOAuthTargetKind.Install,
      id: install.id,
    });
    return { kind: PluginConnectStartKind.SignIn, authorizeUrl };
  } catch (error) {
    if (hasCode(error, PLUGIN_OAUTH_NOT_SUPPORTED_CODE)) {
      return { kind: PluginConnectStartKind.OpenDetails };
    }
    throw error;
  }
}
