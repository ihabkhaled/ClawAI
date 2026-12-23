import { describe, expect, it } from 'vitest';

import { PluginAuthKind } from '@/enums/plugin-auth-kind.enum';
import { PluginConnectPhase, PluginConnectStatus } from '@/enums/plugin-connect-request.enum';
import { PluginConnectionsFilter } from '@/enums/plugin-connections-filter.enum';
import { PluginOAuthTokenAuthMethod } from '@/enums/plugin-oauth-token-auth-method.enum';
import { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import { PluginToolPermission } from '@/enums/plugin-tool-permission.enum';
import type { PluginConnectRequestView } from '@/types/plugin-connect.types';
import type { PluginConnectionView } from '@/types/plugin-connections.types';
import type { PluginOAuthAppView } from '@/types/plugin-oauth-apps.types';
import { parseAdminPluginsTab } from '@/utilities/plugin-admin-tab.utility';
import {
  buildConnectCards,
  connectReasonKey,
  formatCountdown,
  isOpenConnectRequest,
} from '@/utilities/plugin-connect.utility';
import { parseConnectedLanding } from '@/utilities/plugin-connected-landing.utility';
import {
  connectionCategories,
  filterConnections,
  groupConnections,
  isRiskAlways,
} from '@/utilities/plugin-connections.utility';
import {
  buildOAuthAppBody,
  emptyOAuthAppForm,
  oauthAppFormFromView,
  parseExtraParams,
  validateOAuthAppForm,
} from '@/utilities/plugin-oauth-app-form.utility';

const NOW = Date.parse('2026-12-23T10:00:00.000Z');

function request(overrides: Partial<PluginConnectRequestView> = {}): PluginConnectRequestView {
  return {
    id: 'r1',
    slug: 'github',
    name: 'GitHub',
    iconKey: 'github',
    authKind: PluginAuthKind.OAuth2Pkce,
    reason: 'NEEDS_ACCOUNT',
    status: PluginConnectStatus.Pending,
    conversationId: 'c1',
    messageId: null,
    expiresAt: new Date(NOW + 60_000).toISOString(),
    ...overrides,
  };
}

describe('connect requests', () => {
  it('open means pending and not past its deadline', () => {
    expect(isOpenConnectRequest(request(), NOW)).toBe(true);
    expect(isOpenConnectRequest(request({ status: PluginConnectStatus.Expired }), NOW)).toBe(false);
    expect(isOpenConnectRequest(request({ expiresAt: new Date(NOW - 1).toISOString() }), NOW)).toBe(
      false,
    );
  });

  it('a reason code is a key; an unknown one is the general sentence', () => {
    expect(connectReasonKey('NEEDS_ACCOUNT')).toBe('pluginConnect.reason.needsAccount');
    expect(connectReasonKey('NEEDS_INSTALL')).toBe('pluginConnect.reason.needsAccount');
    expect(connectReasonKey('anything the model wrote')).toBe('pluginConnect.reason.general');
  });

  it('counts down as m:ss and never below zero', () => {
    expect(formatCountdown(125)).toBe('2:05');
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it('draws open requests in the server order and not the closed ones', () => {
    const cards = buildConnectCards(
      [request({ id: 'a' }), request({ id: 'b', status: PluginConnectStatus.Declined })],
      {},
      NOW,
    );
    expect(cards.map((card) => card.request.id)).toEqual(['a']);
    expect(cards[0]?.phase).toBe(PluginConnectPhase.Ask);
  });

  it('keeps the local progress of a request the user already answered', () => {
    const open = request();
    const cards = buildConnectCards(
      [open],
      {
        r1: { request: open, phase: PluginConnectPhase.Waiting, authorizeUrl: null, failed: false },
      },
      NOW,
    );
    expect(cards[0]?.phase).toBe(PluginConnectPhase.Waiting);
  });
});

describe('connections list', () => {
  const make = (overrides: Partial<PluginConnectionView>): PluginConnectionView => ({
    slug: 's',
    name: 'Name',
    iconKey: 'x',
    category: 'WORK',
    connected: false,
    needsAdminSetup: false,
    tools: [],
    ...overrides,
  });
  const all = [
    make({ slug: 'b', name: 'Beta', category: 'WORK', connected: true }),
    make({ slug: 'a', name: 'Alpha', category: 'WORK' }),
    make({ slug: 'c', name: 'Cal', category: 'CALENDAR' }),
  ];

  it('groups by category and sorts both levels', () => {
    const groups = groupConnections(all);
    expect(groups.map((group) => group.category)).toEqual(['CALENDAR', 'WORK']);
    expect(groups[1]?.items.map((item) => item.name)).toEqual(['Alpha', 'Beta']);
    expect(connectionCategories(all)).toEqual(['CALENDAR', 'WORK']);
  });

  it('filters by search, category and connected only', () => {
    expect(
      filterConnections(all, { q: 'al', category: '', show: PluginConnectionsFilter.All }),
    ).toHaveLength(2);
    expect(
      filterConnections(all, { q: '', category: 'CALENDAR', show: PluginConnectionsFilter.All }),
    ).toHaveLength(1);
    expect(
      filterConnections(all, { q: '', category: '', show: PluginConnectionsFilter.Connected }),
    ).toHaveLength(1);
  });

  it('a kind with no tools is never "on"; one non-always tool turns it off', () => {
    const tool = (permission: PluginToolPermission) => ({
      name: 'n',
      title: 't',
      risk: PluginRiskLevel.Read,
      permission,
    });
    expect(isRiskAlways([], PluginRiskLevel.Read)).toBe(false);
    expect(isRiskAlways([tool(PluginToolPermission.Always)], PluginRiskLevel.Read)).toBe(true);
    expect(
      isRiskAlways(
        [tool(PluginToolPermission.Always), tool(PluginToolPermission.Ask)],
        PluginRiskLevel.Read,
      ),
    ).toBe(false);
  });
});

describe('landing and tab parsing', () => {
  it('only a plain slug is kept, and connected=0 is a failure', () => {
    expect(parseConnectedLanding(new URLSearchParams('slug=github&connected=1'))).toEqual({
      slug: 'github',
      connected: true,
    });
    expect(parseConnectedLanding(new URLSearchParams('slug=..%2Fx&connected=0'))).toEqual({
      slug: null,
      connected: false,
    });
  });

  it('an unknown admin tab is the first tab', () => {
    expect(parseAdminPluginsTab('oauth-apps')).toBe('oauth-apps');
    expect(parseAdminPluginsTab('nope')).not.toBe('nope');
    expect(parseAdminPluginsTab(null)).not.toBe('oauth-apps');
  });
});

describe('OAuth app form', () => {
  const stored: PluginOAuthAppView = {
    name: 'google',
    clientId: 'client-1',
    hasSecret: true,
    tokenAuthMethod: PluginOAuthTokenAuthMethod.ClientSecretPost,
    scopeSeparator: ' ',
    extraAuthorizeParams: { access_type: 'offline' },
    usePkce: true,
    authorizeUrl: 'https://a.example/auth',
    tokenUrl: null,
    revocationUrl: null,
    slugs: ['gmail', 'drive'],
    updatedAt: '2026-12-23T00:00:00.000Z',
  };

  it('a new app needs its secret; an edit keeps the stored one when left blank', () => {
    const values = { ...emptyOAuthAppForm(), name: 'google', clientId: 'abc', slugsText: 'gmail' };
    expect(validateOAuthAppForm(values, false, false).clientSecret).toBeDefined();
    const edited = oauthAppFormFromView(stored);
    expect(validateOAuthAppForm(edited, true, true).clientSecret).toBeUndefined();
  });

  it('the secret is sent only when typed, and the stored addresses go back so the server keeps them', () => {
    const edited = oauthAppFormFromView(stored);
    const blank = buildOAuthAppBody(edited, stored);
    expect('clientSecret' in blank).toBe(false);
    expect(blank.authorizeUrl).toBe('https://a.example/auth');
    const typed = buildOAuthAppBody({ ...edited, clientSecret: 'a-made-up-value' }, stored);
    expect(typed.clientSecret).toBe('a-made-up-value');
  });

  it('the form never carries the stored secret back (the view has none)', () => {
    expect(oauthAppFormFromView(stored).clientSecret).toBe('');
  });

  it('reads extra parameters as name=value lines and refuses a broken line', () => {
    expect(parseExtraParams('access_type=offline\nprompt=consent')).toEqual({
      access_type: 'offline',
      prompt: 'consent',
    });
    expect(parseExtraParams('no equals sign')).toBeNull();
  });
});
