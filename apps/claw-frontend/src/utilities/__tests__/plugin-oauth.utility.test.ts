import { describe, expect, it } from 'vitest';

import { PluginOAuthReturnReason } from '@/enums/plugin-oauth-return-reason.enum';
import {
  oauthNotice,
  oauthRedirectUri,
  parseOAuthReturn,
  parseOAuthScopes,
  withoutOAuthReturn,
} from '@/utilities/plugin-oauth.utility';

const parse = (search: string) => parseOAuthReturn(new URLSearchParams(search));
const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}|${Object.values(params).join(',')}`;

describe('parseOAuthReturn', () => {
  it('reads a success, with the server it was for', () => {
    expect(parse('connected=1&server=s1')).toEqual({
      connected: true,
      reason: null,
      serverId: 's1',
    });
  });

  it.each([
    ['expired', PluginOAuthReturnReason.Expired],
    ['denied', PluginOAuthReturnReason.Denied],
    ['failed', PluginOAuthReturnReason.Failed],
    ['something-new', PluginOAuthReturnReason.Failed],
  ])('reads the failure reason %s', (reason, expected) => {
    expect(parse(`connected=0&reason=${reason}`)).toMatchObject({
      connected: false,
      reason: expected,
    });
  });

  it('is null on an ordinary visit', () => {
    expect(parse('')).toBeNull();
    expect(parse('q=search&reason=denied')).toBeNull();
    expect(parse('connected=yes')).toBeNull();
  });
});

describe('withoutOAuthReturn', () => {
  it('removes only the sign-in result', () => {
    expect(withoutOAuthReturn('/plugins', 'connected=0&reason=expired')).toBe('/plugins');
    expect(withoutOAuthReturn('/plugins', 'q=web&connected=1&server=s1')).toBe('/plugins?q=web');
  });
});

describe('oauthRedirectUri', () => {
  it('is the callback on this host, always https', () => {
    expect(oauthRedirectUri('claw.example.com')).toBe(
      'https://claw.example.com/api/v1/plugins/oauth/callback',
    );
  });
});

describe('parseOAuthScopes', () => {
  it('splits on spaces and commas and drops repeats', () => {
    expect(parseOAuthScopes(' read, write\nread  ')).toEqual(['read', 'write']);
    expect(parseOAuthScopes('  ')).toEqual([]);
  });
});

describe('oauthNotice', () => {
  it('names the server that signed in and says its tools need approval', () => {
    expect(oauthNotice({ connected: true, reason: null, serverId: 's1' }, 'Docs', t)).toEqual({
      connected: true,
      title: 'pluginsOAuth.result.connectedNamedTitle|Docs',
      description: 'pluginsOAuth.result.connectedServer',
    });
  });

  it('says a plugin is ready', () => {
    expect(oauthNotice({ connected: true, reason: null, serverId: null }, undefined, t)).toEqual({
      connected: true,
      title: 'pluginsOAuth.result.connectedTitle',
      description: 'pluginsOAuth.result.connected',
    });
  });

  it('gives the reason of a failure', () => {
    expect(
      oauthNotice(
        { connected: false, reason: PluginOAuthReturnReason.Denied, serverId: null },
        undefined,
        t,
      ),
    ).toEqual({
      connected: false,
      title: 'pluginsOAuth.result.failedTitle',
      description: 'pluginsOAuth.result.denied',
    });
  });
});
