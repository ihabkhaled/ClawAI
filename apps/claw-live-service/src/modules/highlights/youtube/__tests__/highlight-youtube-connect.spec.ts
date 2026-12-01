import { createHash } from 'node:crypto';

import { sha256Hex } from '../../../../common/utilities/hash.utility';
import {
  ADMIN,
  ALICE,
  BOB,
  CLIENT_ID,
  REDIRECT_URI,
  TEST_KEY,
  YoutubeHarness,
} from './support/youtube-harness';

let world: YoutubeHarness;

beforeEach(async () => {
  world = await YoutubeHarness.start();
});

afterEach(async () => {
  await world.stop();
});

const CONSENT = { consentVersion: 'highlight-youtube-consent-v1' };

function start(userId = ALICE, body: Record<string, unknown> = CONSENT) {
  return world.call('POST', '/highlights/youtube/oauth/start', { user: userId, body });
}

/** Starts a sign-in and lets the fake Google issue a code bound to its PKCE challenge. */
async function signIn(userId: string, grant: Record<string, unknown> = {}) {
  const started = await start(userId);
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

function complete(userId: string, code: string, state: string) {
  return world.call('POST', '/highlights/youtube/oauth/complete', {
    user: userId,
    body: { code, state },
  });
}

describe('admin youtube-app', () => {
  it('stores the secret sealed and never returns it', async () => {
    const saved = await world.configureApp();

    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      clientId: CLIENT_ID,
      hasClientSecret: true,
      redirectUri: REDIRECT_URI,
      enabled: true,
    });
    const read = await world.call('GET', '/highlights/admin/youtube-app', { user: ADMIN });
    expect(read.text + saved.text).not.toContain(world.google.clientSecret);
    const [row] = world.db.highlightYoutubeAppConfig.rows;
    expect(String(row?.['clientSecretCipher'])).not.toContain(world.google.clientSecret);
    expect(JSON.stringify(row)).not.toContain(TEST_KEY);
  });

  // The owner launches with uploading prepared and adds the keys later (2026-11-30).
  it('is present and waiting for keys, with the address to copy into Google', async () => {
    const read = await world.call('GET', '/highlights/admin/youtube-app', { user: ADMIN });

    expect(read.status).toBe(200);
    expect(read.body).toEqual({
      clientId: null,
      hasClientSecret: false,
      redirectUri: REDIRECT_URI,
      enabled: false,
      updatedAt: null,
      configured: false,
      state: 'NOT_CONFIGURED',
      missing: ['CLIENT_ID', 'CLIENT_SECRET'],
      uploadsEnabledByPolicy: true,
    });
  });

  it('saves a client id, secret and switch without the redirect address', async () => {
    const saved = await world.call('PUT', '/highlights/admin/youtube-app', {
      user: ADMIN,
      body: { clientId: CLIENT_ID, clientSecret: world.google.clientSecret, enabled: false },
    });

    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      redirectUri: REDIRECT_URI,
      configured: true,
      state: 'DISABLED',
      missing: [],
    });
    expect((await world.configureApp()).body).toMatchObject({ configured: true, state: 'READY' });
  });

  it('asks for the secret again when the stored one can no longer be opened', async () => {
    await world.configureApp();
    Object.assign(world.db.highlightYoutubeAppConfig.rows[0]!, { clientSecretCipher: 'broken' });

    const read = await world.call('GET', '/highlights/admin/youtube-app', { user: ADMIN });

    expect(read.body).toMatchObject({
      hasClientSecret: true,
      configured: false,
      state: 'NOT_CONFIGURED',
      missing: ['CLIENT_SECRET'],
    });
  });

  it('says when the policy keeps uploads off', async () => {
    world.config.uploadsEnabled = false;
    const saved = await world.configureApp();
    expect(saved.body).toMatchObject({ state: 'READY', uploadsEnabledByPolicy: false });
  });

  it('refuses another redirect address', async () => {
    const answer = await world.call('PUT', '/highlights/admin/youtube-app', {
      user: ADMIN,
      body: {
        clientId: CLIENT_ID,
        clientSecret: 'secret',
        redirectUri: 'https://evil.example/highlights/youtube/callback',
        enabled: true,
      },
    });

    expect(answer.status).toBe(400);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_SETTINGS_INVALID');
    expect(world.db.highlightYoutubeAppConfig.rows).toHaveLength(0);
  });

  it('keeps the secret only for the same client id', async () => {
    await world.configureApp();
    const save = (clientId: string) =>
      world.call('PUT', '/highlights/admin/youtube-app', {
        user: ADMIN,
        body: { clientId, redirectUri: REDIRECT_URI, enabled: false },
      });

    expect((await save(CLIENT_ID)).status).toBe(200);
    const changed = await save('999-other.apps.googleusercontent.com');

    expect(changed.status).toBe(400);
    expect(changed.body['errorCode']).toBe('HIGHLIGHT_SETTINGS_INVALID');
    expect(world.db.highlightYoutubeAppConfig.rows[0]?.['clientId']).toBe(CLIENT_ID);
  });

  it('is closed to a user without the admin permission', async () => {
    const answer = await world.call('GET', '/highlights/admin/youtube-app', { user: ALICE });

    expect(answer.status).toBe(403);
  });
});

describe('the gate', () => {
  it('says it waits for keys, not that uploads are off, while neither is set', async () => {
    world.config.uploadsEnabled = false;
    expect((await start()).body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_NOT_CONFIGURED');
  });

  it('reports NOT_CONFIGURED and refuses to connect before the admin sets the app up', async () => {
    const accounts = await world.call('GET', '/highlights/youtube/accounts', { user: ALICE });
    const started = await start();

    expect(accounts.body).toEqual({ availability: 'NOT_CONFIGURED', items: [] });
    expect(started.status).toBe(422);
    expect(started.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_NOT_CONFIGURED');
  });

  it.each([
    ['feature off', { featureEnabled: false }, 403, 'FEATURE_PLATFORM_CLOSED'],
    ['kill switch', { killSwitch: true }, 403, 'FEATURE_PLATFORM_CLOSED'],
    ['uploads off', { uploadsEnabled: false }, 422, 'HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED'],
  ])('refuses a new connection with the %s', async (_name, change, status, code) => {
    await world.configureApp();
    Object.assign(world.config, change);

    const started = await start();
    const accounts = await world.call('GET', '/highlights/youtube/accounts', { user: ALICE });

    expect(started.status).toBe(status);
    expect(started.body['errorCode']).toBe(code);
    expect(accounts.status).toBe(200);
    expect(accounts.body['availability']).toBe('DISABLED');
  });

  it('is closed while the app is switched off', async () => {
    await world.configureApp(false);

    expect((await start()).body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED');
  });

  it('answers availability for a YouTube source before anything else', async () => {
    await world.configureApp();

    await expect(
      world.port.availability({ userId: ALICE, sourcePlatform: 'YOUTUBE' }),
    ).resolves.toBe('SOURCE_IS_YOUTUBE');
    await expect(
      world.port.availability({ userId: ALICE, sourcePlatform: 'TWITCH' }),
    ).resolves.toBe('AVAILABLE');
  });
});

describe('OAuth with PKCE and a single-use state', () => {
  beforeEach(async () => {
    await world.configureApp();
  });

  it('sends exactly our two scopes, offline access, S256 and the fixed redirect', async () => {
    const { url, state } = await signIn(ALICE);

    expect(url.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent select_account',
      include_granted_scopes: 'false',
      code_challenge_method: 'S256',
      scope:
        'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
    });
    expect(url.toString()).not.toContain(world.google.clientSecret);
    const [row] = world.db.highlightOauthState.rows;
    expect(row?.['stateHash']).toBe(sha256Hex(state));
    expect(JSON.stringify(row)).not.toContain(state);
  });

  it('connects: the verifier matches the challenge and only a sealed token is stored', async () => {
    const { code, state, url } = await signIn(ALICE, { channelTitle: 'Alice\u0007 channel' });

    const connected = await complete(ALICE, code, state);

    expect(connected.status).toBe(200);
    expect(connected.body).toMatchObject({
      channelId: 'UC-one',
      channelTitle: 'Alice  channel',
      status: 'ACTIVE',
    });
    expect(connected.text).not.toContain('refresh-');
    expect(connected.text).not.toContain('access-');
    const [row] = world.db.highlightYoutubeAccount.rows;
    expect(row?.['userId']).toBe(ALICE);
    expect(String(row?.['refreshTokenCipher'])).not.toContain('refresh-');
    expect(url.searchParams.get('code_challenge')).toHaveLength(
      createHash('sha256').digest('base64url').length,
    );
  });

  it('stores the consent version and the time the user accepted it', async () => {
    const { code, state } = await signIn(ALICE);
    // The user ticked the consent box and pressed connect five minutes before Google came back.
    const acceptedAt = new Date(Date.now() - 5 * 60_000);
    world.db.highlightOauthState.rows[0]!['createdAt'] = acceptedAt;

    expect((await complete(ALICE, code, state)).status).toBe(200);

    expect(world.db.highlightYoutubeAccount.rows[0]).toMatchObject({
      consentVersion: CONSENT.consentVersion,
      consentedAt: acceptedAt,
    });
  });

  it('refuses a replayed state', async () => {
    const { code, state } = await signIn(ALICE);
    await complete(ALICE, code, state);

    const again = await complete(ALICE, code, state);

    expect(again.status).toBe(422);
    expect(again.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID');
    expect(world.google.calls('token')).toHaveLength(1);
  });

  it("refuses another user's state without spending it", async () => {
    const { code, state } = await signIn(ALICE);

    const forced = await complete(BOB, code, state);

    expect(forced.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID');
    expect(world.google.calls('token')).toHaveLength(0);
    expect((await complete(ALICE, code, state)).status).toBe(200);
  });

  it('refuses an expired or unknown state', async () => {
    const { code, state } = await signIn(ALICE);
    world.db.highlightOauthState.rows[0]!['expiresAt'] = new Date(Date.now() - 1);

    expect((await complete(ALICE, code, state)).body['errorCode']).toBe(
      'HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID',
    );
    expect((await complete(ALICE, code, 'unknown-state')).body['errorCode']).toBe(
      'HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID',
    );
  });

  it('keeps one pending sign-in per user', async () => {
    const first = await signIn(ALICE);
    await signIn(ALICE);

    expect(world.db.highlightOauthState.rows).toHaveLength(1);
    expect((await complete(ALICE, first.code, first.state)).status).toBe(422);
  });

  it('refuses an unknown consent version and a malformed body', async () => {
    expect((await start(ALICE, { consentVersion: 'v0' })).body['errorCode']).toBe(
      'HIGHLIGHT_SETTINGS_INVALID',
    );
    expect((await complete(ALICE, 'has space', 'state')).status).toBe(400);
    expect((await complete(ALICE, 'x'.repeat(5000), 'state')).status).toBe(400);
    expect((await start(ALICE, { ...CONSENT, redirectUri: 'https://evil.example' })).status).toBe(
      400,
    );
  });

  it('revokes and refuses a grant with a missing scope', async () => {
    const { code, state } = await signIn(ALICE, {
      scopes: 'https://www.googleapis.com/auth/youtube.upload',
    });

    const answer = await complete(ALICE, code, state);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SCOPE_MISSING');
    expect(world.google.revoked).toHaveLength(1);
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
  });

  it('revokes and refuses a grant without a refresh token', async () => {
    const { code, state } = await signIn(ALICE, { refreshToken: null });

    expect((await complete(ALICE, code, state)).body['errorCode']).toBe(
      'HIGHLIGHT_YOUTUBE_SCOPE_MISSING',
    );
    expect(world.google.revoked).toHaveLength(1);
  });

  it('revokes a grant of an account with no channel', async () => {
    const { code, state } = await signIn(ALICE, { channelId: null });

    expect((await complete(ALICE, code, state)).body['errorCode']).toBe(
      'HIGHLIGHT_YOUTUBE_NO_CHANNEL',
    );
    expect(world.google.revoked).toHaveLength(1);
  });

  // The commonest setup mistake: the YouTube Data API v3 was never enabled in the Google project.
  it('says the Google app is not set up when the YouTube API is not enabled', async () => {
    const { code, state } = await signIn(ALICE);
    world.google.fault('channels', { status: 403, reason: 'accessNotConfigured' });

    const answer = await complete(ALICE, code, state);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_NOT_CONFIGURED');
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
  });

  it("refuses another user's channel WITHOUT revoking their grant", async () => {
    world.linkChannel(BOB, 'UC-one');
    const { code, state } = await signIn(ALICE);

    const answer = await complete(ALICE, code, state);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_CHANNEL_TAKEN');
    expect(world.google.revoked).toHaveLength(0);
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(1);
  });

  it('reports a refused code and a wrong app secret', async () => {
    const denied = await signIn(ALICE);
    expect((await complete(ALICE, 'other-code', denied.state)).body['errorCode']).toBe(
      'HIGHLIGHT_YOUTUBE_OAUTH_DENIED',
    );
    const broken = await signIn(ALICE);
    world.google.fault('token', { status: 401, reason: 'invalid_client' });
    expect((await complete(ALICE, broken.code, broken.state)).body['errorCode']).toBe(
      'HIGHLIGHT_YOUTUBE_NOT_CONFIGURED',
    );
  });

  it('reconnecting releases the uploads that waited and drops a pending revocation', async () => {
    const old = world.linkChannel(BOB, 'UC-one', 'acc-old');
    old['status'] = 'REVOKED';
    const mine = world.linkChannel(ALICE, 'UC-one', 'acc-mine');
    mine['status'] = 'REAUTH_REQUIRED';
    const held = world.db.highlightPublication.add({
      userId: ALICE,
      accountId: 'acc-mine',
      errorCode: 'HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED',
    });
    const { code, state } = await signIn(ALICE);

    expect((await complete(ALICE, code, state)).status).toBe(200);

    expect(world.db.highlightYoutubeAccount.rows.map((row) => row['id'])).toEqual(['acc-mine']);
    expect(world.db.highlightYoutubeAccount.get('acc-mine')).toMatchObject({
      status: 'ACTIVE',
      tokenVersion: 1,
    });
    expect(held['errorCode']).toBeNull();
  });
});

describe('disconnect and account deletion', () => {
  beforeEach(async () => {
    await world.configureApp();
  });

  it("is owner-scoped: another user's channel is a 404", async () => {
    world.linkChannel(ALICE);

    const answer = await world.call('DELETE', '/highlights/youtube/accounts/acc-user-alice', {
      user: BOB,
    });

    expect(answer.status).toBe(404);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
    expect(world.google.revoked).toHaveLength(0);
  });

  it('revokes the grant and deletes the channel and its uploads, also with the feature off', async () => {
    world.linkChannel(ALICE);
    world.db.highlightPublication.add({
      userId: ALICE,
      accountId: 'acc-user-alice',
      videoId: 'v1',
    });
    world.config.killSwitch = true;

    const answer = await world.call('DELETE', '/highlights/youtube/accounts/acc-user-alice', {
      user: ALICE,
    });

    expect(answer.status).toBe(204);
    expect(world.google.revoked).toEqual(['refresh-of-acc-user-alice']);
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
    expect(world.db.highlightPublication.rows).toHaveLength(0);
  });

  it('keeps a failed revocation hidden, retries it and destroys the token after 7 days', async () => {
    world.linkChannel(ALICE);
    world.google.fault('revoke', { status: 503 }, { status: 503 });

    await world.call('DELETE', '/highlights/youtube/accounts/acc-user-alice', { user: ALICE });

    const row = world.db.highlightYoutubeAccount.get('acc-user-alice');
    expect(row).toMatchObject({ status: 'REVOKED', channelTitle: '' });
    const listed = await world.call('GET', '/highlights/youtube/accounts', { user: ALICE });
    expect(listed.body['items']).toEqual([]);
    await world.tick(new Date(Date.now() + 2 * 60 * 60_000));
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(1);
    world.google.fault('revoke', { status: 503 });
    await world.tick(new Date(Date.now() + 8 * 24 * 60 * 60_000));
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
  });

  it('destroys an unrevoked token before the 7-day deletion deadline', async () => {
    world.linkChannel(ALICE);
    world.google.fault('revoke', { status: 503 }, { status: 503 });
    await world.call('DELETE', '/highlights/youtube/accounts/acc-user-alice', { user: ALICE });
    world.google.fault('revoke', { status: 503 });

    // The next hourly retry after this one would already be past seven days.
    await world.tick(new Date(Date.now() + 6 * 24 * 60 * 60_000 + 60_000));

    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
  });

  it('purgeUser revokes every grant, removes every row and is idempotent', async () => {
    world.linkChannel(ALICE, 'UC-a', 'acc-a');
    world.linkChannel(ALICE, 'UC-b', 'acc-b');
    world.linkChannel(BOB);
    world.db.highlightPublication.add({ userId: ALICE, accountId: 'acc-a' });

    await world.port.purgeUser(ALICE);
    await world.port.purgeUser(ALICE);

    expect(world.google.revoked.sort()).toEqual(['refresh-of-acc-a', 'refresh-of-acc-b']);
    expect(world.db.highlightYoutubeAccount.rows.map((row) => row['userId'])).toEqual([BOB]);
    expect(world.db.highlightPublication.rows).toHaveLength(0);
  });

  it('purgeUser does not throw when Google is unreachable', async () => {
    world.linkChannel(ALICE);
    world.google.fault('revoke', { status: 0 }, { status: 0 }, { status: 0 });

    await expect(world.port.purgeUser(ALICE)).resolves.toBeUndefined();

    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
  });
});
