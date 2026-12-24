import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { PlatformAppMode } from '../../admin-curation/types/platform-seed.types';
import { platformAppModeOf } from '../../platform-connections/utilities/platform-app-mode.utility';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { localizeText } from './localize-entry.utility';
import {
  CONNECT_NAME_MAX_CHARS,
  CONNECT_SUMMARY_MAX_CHARS,
} from '../constants/connect-requests.constants';
import type { EntryFacts, PlatformEntryRecord } from '../types/connect-request.types';

/** What the connect flow needs from an entry's manifest and translations; null when the manifest is unusable. */
export function entryFacts(entry: PlatformEntryRecord): EntryFacts | null {
  const parsed = parsePluginManifest(entry.manifest);
  if (!parsed.ok) return null;
  const auth = parsed.manifest.auth;
  const text = localizeText(entry.translations);
  return {
    name: text.name.slice(0, CONNECT_NAME_MAX_CHARS) || entry.slug,
    summary: text.summary.slice(0, CONNECT_SUMMARY_MAX_CHARS),
    authKind: auth.kind,
    // An OAuth platform is self-serve when no admin app is needed (by the same rule the connections list uses)
    // or the manifest carries a public client id.
    selfServe:
      auth.kind !== AuthKind.OAUTH2_PKCE ||
      platformAppModeOf(entry.slug, parsed.manifest) !== PlatformAppMode.ADMIN_APP ||
      auth.oauth.clientId !== undefined,
  };
}
