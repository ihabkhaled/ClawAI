import {
  PLUGIN_CONNECTED_PARAM_OK,
  PLUGIN_CONNECTED_PARAM_SLUG,
  PLUGIN_SLUG_PATTERN,
} from '@/constants/plugin-connect.constants';
import type { PluginConnectedLanding } from '@/types/plugin-connections.types';

/**
 * What the sign-in's address says: which platform, and whether it worked. Only `connected=0`
 * reads as a failure; a slug that is not a plain catalogue slug is dropped, never shown.
 */
export function parseConnectedLanding(
  params: Pick<URLSearchParams, 'get'>,
): PluginConnectedLanding {
  const slug = params.get(PLUGIN_CONNECTED_PARAM_SLUG);
  return {
    slug: slug !== null && PLUGIN_SLUG_PATTERN.test(slug) ? slug : null,
    connected: params.get(PLUGIN_CONNECTED_PARAM_OK) !== '0',
  };
}
