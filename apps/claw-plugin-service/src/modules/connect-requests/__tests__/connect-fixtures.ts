import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { ConnectRequestState } from '../../../common/enums/connect-request-status.enum';
import { type PluginManifestInput } from '../../catalog/schemas/plugin-manifest.schema';
import { WEATHER_MANIFEST } from '../../seeding/constants/manifests/weather.manifest';
import { KEYED_MANIFEST } from '../../installs/__tests__/install-record.fixture';
import type {
  ConnectRequestRow,
  ConnectSettings,
  PlatformEntryRecord,
  PlatformInstallRecord,
} from '../types/connect-request.types';

export const USER = 'user-1';
export const OTHER_USER = 'user-2';
export const REQUEST_ID = '5b0f6a58-1d5c-4f5e-9d3f-0a1b2c3d4e5f';
export const INSTALL_ID = '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10';
export const NOW = new Date('2026-12-23T12:00:00.000Z');

export const OAUTH_MANIFEST: PluginManifestInput = {
  ...WEATHER_MANIFEST,
  slug: 'git-host',
  auth: {
    kind: AuthKind.OAUTH2_PKCE,
    oauth: {
      authorizeUrl: 'https://example.com/oauth/authorize',
      tokenUrl: 'https://example.com/oauth/token',
      scopes: ['read'],
      pkce: true,
      clientId: 'public-client-id',
    },
  },
};

export const NO_APP_MANIFEST: PluginManifestInput = {
  ...OAUTH_MANIFEST,
  slug: 'needs-app',
  auth: {
    kind: AuthKind.OAUTH2_PKCE,
    oauth: {
      authorizeUrl: 'https://example.com/oauth/authorize',
      tokenUrl: 'https://example.com/oauth/token',
      scopes: ['read'],
      pkce: true,
    },
  },
};

export function entryOf(manifest: PluginManifestInput): PlatformEntryRecord {
  return {
    id: `entry-${manifest.slug}`,
    slug: manifest.slug,
    category: manifest.category,
    iconKey: manifest.iconKey,
    translations: manifest.translations,
    allowedPlanSlugs: [],
    currentVersionId: `v-${manifest.slug}`,
    manifest,
  };
}

export const GIT_ENTRY = entryOf(OAUTH_MANIFEST);
export const KEYED_ENTRY = entryOf(KEYED_MANIFEST);
export const PUBLIC_ENTRY = entryOf(WEATHER_MANIFEST);
export const NO_APP_ENTRY = entryOf(NO_APP_MANIFEST);

export function installOf(
  slug: string,
  overrides: Partial<PlatformInstallRecord> = {},
): PlatformInstallRecord {
  return { id: INSTALL_ID, slug, enabled: true, hasCredential: false, ...overrides };
}

export function rowOf(overrides: Partial<ConnectRequestRow> = {}): ConnectRequestRow {
  return {
    id: REQUEST_ID,
    userId: USER,
    slug: 'git-host',
    conversationId: 'thread-1',
    messageId: 'message-1',
    surface: 'chat',
    reason: 'NEEDS_INSTALL',
    status: ConnectRequestState.PENDING,
    installId: null,
    neverSuggest: false,
    createdAt: NOW,
    expiresAt: new Date(NOW.getTime() + 600_000),
    decidedAt: null,
    pendingKey: 'key',
    ...overrides,
  };
}

/** The `connections.*` settings as seeded (the old constants of the connect flow). */
export const SETTINGS: ConnectSettings = {
  autoSuggest: true,
  requestTtlMs: 600_000,
  maxPlatformsPerTurn: 3,
  maxCandidates: 80,
  waitPollMs: 1000,
  catalogCacheMs: 60_000,
  clientTiming: {
    pollFastMs: 2000,
    pollSlowMs: 5000,
    pollFastWindowMs: 180_000,
    pollMaxMs: 660_000,
    lingerMs: 4000,
    closeDelayMs: 1500,
  },
};
