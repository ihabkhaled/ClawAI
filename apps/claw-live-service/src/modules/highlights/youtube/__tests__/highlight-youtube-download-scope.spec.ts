// The experimental `youtube.download` permission (ADR-237 note, 2026-12-02): an optional extra on
// the sign-in request behind a policy switch that is off by default. The real module runs over HTTP
// against the fake Google; nothing here calls any other address with the scope.

import { Logger } from '@nestjs/common';

import { HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE } from '../constants/highlight-youtube.constants';
import {
  highlightDownloadScopeGranted,
  highlightRequestedScopes,
  highlightScopesGranted,
} from '../utilities/highlight-youtube-oauth.utility';
import { FAKE_UPLOAD_SCOPES } from './support/fake-google';
import { ALICE, YoutubeHarness } from './support/youtube-harness';

const CONSENT = { consentVersion: 'highlight-youtube-consent-v1' };
const WITH_DOWNLOAD = `${FAKE_UPLOAD_SCOPES} ${HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE}`;
const TODAY_SCOPES =
  'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';

let world: YoutubeHarness;
let logged: string[];

beforeEach(async () => {
  logged = [];
  const record = (message: unknown): void => {
    logged.push(String(message));
  };
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(record);
  }
  world = await YoutubeHarness.start();
  await world.configureApp();
});

afterEach(async () => {
  await world.stop();
  vi.restoreAllMocks();
});

async function signIn(grant: Record<string, unknown> = {}) {
  const started = await world.call('POST', '/highlights/youtube/oauth/start', {
    user: ALICE,
    body: CONSENT,
  });
  expect(started.status).toBe(200);
  const url = new URL(String(started.body['authorizationUrl']));
  const code = `code-${String(Math.random()).slice(2)}`;
  world.google.codes.set(code, {
    channelId: 'UC-one',
    challenge: url.searchParams.get('code_challenge') ?? '',
    ...grant,
  });
  return { url, code, state: url.searchParams.get('state') ?? '' };
}

function complete(code: string, state: string) {
  return world.call('POST', '/highlights/youtube/oauth/complete', {
    user: ALICE,
    body: { code, state },
  });
}

describe('the sign-in request', () => {
  it("is exactly today's request while the switch is absent", async () => {
    const { url } = await signIn();

    expect(url.searchParams.get('scope')).toBe(TODAY_SCOPES);
    expect(url.toString()).not.toContain('download');
    expect([...url.searchParams.keys()]).toEqual([
      'client_id',
      'redirect_uri',
      'response_type',
      'scope',
      'access_type',
      'prompt',
      'include_granted_scopes',
      'state',
      'code_challenge',
      'code_challenge_method',
    ]);
  });

  it('is the same request while the switch is false', async () => {
    const before = (await signIn()).url;
    world.config.youtubeDownloadScopeEnabled = false;
    const after = (await signIn()).url;

    expect(after.searchParams.get('scope')).toBe(before.searchParams.get('scope'));
    expect(after.searchParams.get('scope')).toBe(TODAY_SCOPES);
  });

  it('adds youtube.download after our two scopes while the switch is on', async () => {
    world.config.youtubeDownloadScopeEnabled = true;

    const { url } = await signIn();

    expect(url.searchParams.get('scope')).toBe(
      `${TODAY_SCOPES} ${HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE}`,
    );
    expect(url.searchParams.get('include_granted_scopes')).toBe('false');
    expect(url.origin).toBe('https://accounts.google.com');
  });
});

describe('the callback', () => {
  beforeEach(() => {
    world.config.youtubeDownloadScopeEnabled = true;
  });

  it('connects with the permission granted, records it and checks the token once', async () => {
    const { code, state } = await signIn({ scopes: WITH_DOWNLOAD });

    const connected = await complete(code, state);

    expect(connected.status).toBe(200);
    expect(connected.body).toMatchObject({ channelId: 'UC-one', downloadScopeGranted: true });
    expect(world.db.highlightYoutubeAccount.rows[0]?.['scopes']).toEqual(WITH_DOWNLOAD.split(' '));
    const accounts = await world.call('GET', '/highlights/youtube/accounts', { user: ALICE });
    expect((accounts.body['items'] as Array<Record<string, unknown>>)[0]).toMatchObject({
      downloadScopeGranted: true,
    });
    expect(world.google.calls('tokeninfo')).toHaveLength(1);
  });

  it('sends the token in the POST body only, never in the address, a header or a log', async () => {
    const { code, state } = await signIn({ scopes: WITH_DOWNLOAD });

    await complete(code, state);

    const [accessToken] = [...world.google.accessTokens.keys()];
    expect(world.google.tokenInfoBodies).toEqual([`access_token=${String(accessToken)}`]);
    expect(world.google.tokenInfoUrls).toEqual(['']);
    expect(world.google.calls('tokeninfo')[0]?.authorization).toBeNull();
    expect(logged.join('\n')).not.toContain(String(accessToken));
    expect(logged).toContain('download permission check verified=true');
  });

  it('still connects when the user unticks it, and records that it was not granted', async () => {
    const { code, state } = await signIn({ scopes: FAKE_UPLOAD_SCOPES });

    const connected = await complete(code, state);

    expect(connected.status).toBe(200);
    expect(connected.body).toMatchObject({ downloadScopeGranted: false });
    expect(world.db.highlightYoutubeAccount.rows[0]?.['scopes']).toEqual(
      FAKE_UPLOAD_SCOPES.split(' '),
    );
    expect(world.google.calls('tokeninfo')).toHaveLength(0);
    expect(world.google.revoked).toHaveLength(0);
  });

  it('still refuses a grant that lacks a scope we need, whatever else it holds', async () => {
    const { code, state } = await signIn({
      scopes: `https://www.googleapis.com/auth/youtube.upload ${HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE}`,
    });

    const answer = await complete(code, state);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SCOPE_MISSING');
    expect(world.google.revoked).toHaveLength(1);
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
    expect(world.google.calls('tokeninfo')).toHaveLength(0);
  });

  it('logs a no, and still connects, when Google says the token lacks the permission', async () => {
    const { code, state } = await signIn({
      scopes: WITH_DOWNLOAD,
      tokenInfoScopes: FAKE_UPLOAD_SCOPES,
    });

    const connected = await complete(code, state);

    expect(connected.status).toBe(200);
    expect(logged).toContain('download permission check verified=false');
  });

  it.each([
    ['a server error', { status: 500 }],
    ['a dropped connection', { status: 0 }],
    ['an unreadable answer', { status: 200, body: 'not json' }],
  ])('still connects when the token check gives %s', async (_name, fault) => {
    world.google.fault('tokeninfo', fault);
    const { code, state } = await signIn({ scopes: WITH_DOWNLOAD });

    const connected = await complete(code, state);

    expect(connected.status).toBe(200);
    expect(connected.body).toMatchObject({ downloadScopeGranted: true });
    expect(logged).toContain('download permission check verified=false');
  });

  it('makes no token check once the switch is off, even for a grant that holds the scope', async () => {
    const { code, state } = await signIn({ scopes: WITH_DOWNLOAD });
    world.config.youtubeDownloadScopeEnabled = false;

    const connected = await complete(code, state);

    expect(connected.status).toBe(200);
    expect(world.google.calls('tokeninfo')).toHaveLength(0);
  });

  it('never calls Google for anything but the token check with the permission', async () => {
    const { code, state } = await signIn({ scopes: WITH_DOWNLOAD });

    await complete(code, state);

    expect(world.google.seen.map((entry) => entry.route)).toEqual([
      'token',
      'channels',
      'tokeninfo',
    ]);
  });
});

describe('the connection with the switch off', () => {
  it('reports no permission and makes no token check', async () => {
    const { code, state } = await signIn();

    const connected = await complete(code, state);

    expect(connected.status).toBe(200);
    expect(connected.body).toMatchObject({ downloadScopeGranted: false });
    expect(world.google.seen.map((entry) => entry.route)).toEqual(['token', 'channels']);
  });
});

describe('the scope helpers', () => {
  it('ask for the download permission only when told to', () => {
    expect(highlightRequestedScopes(false).join(' ')).toBe(TODAY_SCOPES);
    expect(highlightRequestedScopes(true).join(' ')).toBe(
      `${TODAY_SCOPES} ${HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE}`,
    );
  });

  it('never count the download permission as one we need', () => {
    const ours = TODAY_SCOPES.split(' ');
    expect(highlightScopesGranted(ours)).toBe(true);
    expect(highlightScopesGranted([...ours, HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE])).toBe(true);
    expect(highlightScopesGranted([ours[0] ?? '', HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE])).toBe(false);
  });

  it('see the download permission in a list of scopes', () => {
    expect(highlightDownloadScopeGranted([HIGHLIGHT_YOUTUBE_DOWNLOAD_SCOPE])).toBe(true);
    expect(highlightDownloadScopeGranted(TODAY_SCOPES.split(' '))).toBe(false);
    expect(highlightDownloadScopeGranted([])).toBe(false);
  });
});
