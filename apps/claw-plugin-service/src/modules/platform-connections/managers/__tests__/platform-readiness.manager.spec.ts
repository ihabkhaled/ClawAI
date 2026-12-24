import { describe, expect, it } from 'vitest';

import { AuthKind } from '../../../../common/enums/auth-kind.enum';
import { MCP_REMOTE_INPUT } from '../../../runtime/__tests__/runtime-fixtures';
import { PlatformAppMode } from '../../../admin-curation/types/platform-seed.types';
import { parsePluginManifest } from '../../../catalog/utilities/parse-plugin-manifest.utility';
import { PlatformReadinessManager } from '../platform-readiness.manager';

const manager = new PlatformReadinessManager({} as never);
const URLS = {
  authorizeUrl: 'https://vendor.example.com/authorize',
  tokenUrl: 'https://vendor.example.com/token',
};

function manifestWith(oauth: Record<string, unknown>) {
  const parsed = parsePluginManifest({
    ...MCP_REMOTE_INPUT,
    auth: { kind: AuthKind.OAUTH2_PKCE, oauth: { pkce: true, ...oauth } },
  });
  return parsed;
}

describe('OAuth block of a manifest', () => {
  it('accepts both addresses, or neither together with discovery', () => {
    expect(manifestWith({ ...URLS, scopes: ['read'] }).ok).toBe(true);
    expect(manifestWith({ discovery: true, scopes: [] }).ok).toBe(true);
  });

  it('refuses one address alone, or no address without discovery', () => {
    expect(manifestWith({ authorizeUrl: URLS.authorizeUrl, scopes: [] }).ok).toBe(false);
    expect(manifestWith({ scopes: [] }).ok).toBe(false);
    expect(manifestWith({ ...URLS, discovery: true, scopes: [] }).ok).toBe(false);
  });

  it('takes Google-style and Microsoft-style scope names', () => {
    const scopes = ['https://www.googleapis.com/auth/drive.readonly', 'Files.Read.All'];
    expect(manifestWith({ discovery: true, scopes }).ok).toBe(true);
  });

  it('refuses a scope with a space or a control character', () => {
    expect(manifestWith({ discovery: true, scopes: ['a b'] }).ok).toBe(false);
    expect(manifestWith({ discovery: true, scopes: ['a\nb'] }).ok).toBe(false);
  });
});

describe('PlatformReadinessManager', () => {
  const bearer = parsePluginManifest({
    ...MCP_REMOTE_INPUT,
    auth: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization' },
  });
  const app = manifestWith({ ...URLS, scopes: [] });
  const discovery = manifestWith({ discovery: true, scopes: [] });
  const get = (parsed: ReturnType<typeof manifestWith>) => {
    if (!parsed.ok) throw new Error('bad manifest');
    return parsed.manifest;
  };

  it('needs no app for a pasted token, and a server that registers clients itself', () => {
    expect(manager.modeOf('custom-x', get(bearer))).toBe(PlatformAppMode.NONE);
    expect(manager.modeOf('custom-x', get(discovery))).toBe(PlatformAppMode.DISCOVERY);
    expect(manager.isReady(PlatformAppMode.NONE, 'custom-x', get(bearer), new Set())).toBe(true);
    expect(manager.isReady(PlatformAppMode.DISCOVERY, 'custom-x', get(discovery), new Set())).toBe(
      true,
    );
  });

  it('needs an app for an OAuth entry with addresses, until one is registered', () => {
    const mode = manager.modeOf('custom-x', get(app));
    expect(mode).toBe(PlatformAppMode.ADMIN_APP);
    expect(manager.isReady(mode, 'custom-x', get(app), new Set())).toBe(false);
    expect(manager.isReady(mode, 'custom-x', get(app), new Set(['custom-x']))).toBe(true);
    expect(manager.isReady(mode, 'custom-x', get(app), new Set(['other']))).toBe(false);
  });
});
