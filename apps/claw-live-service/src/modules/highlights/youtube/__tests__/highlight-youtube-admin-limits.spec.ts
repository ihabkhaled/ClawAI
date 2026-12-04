import { ALICE, YoutubeHarness } from './support/youtube-harness';

let world: YoutubeHarness;

beforeEach(async () => {
  world = await YoutubeHarness.start();
  await world.configureApp();
});

afterEach(async () => {
  await world.stop();
});

describe('the open-upload limit of the policy', () => {
  it('refuses the upload past the number the policy names', async () => {
    world.linkChannel(ALICE);
    const { clipIds } = world.seedJob(ALICE, { clips: 2 });
    Object.assign(world.config, { youtubeOpenPublicationsPerUser: 1 });

    const first = await world.publish(ALICE, clipIds[0]!, `acc-${ALICE}`, 'key-1');
    const second = await world.publish(ALICE, clipIds[1]!, `acc-${ALICE}`, 'key-2');

    expect(first.status).toBeLessThan(300);
    expect(second.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_DAILY_LIMIT');
    expect(world.db.highlightPublication.rows).toHaveLength(1);
  });
});

describe('the connected-channel limit of the policy', () => {
  it('refuses a second channel when the policy allows one', async () => {
    world.linkChannel(ALICE);
    Object.assign(world.config, { youtubeMaxAccountsPerUser: 1 });
    const started = await world.call('POST', '/highlights/youtube/oauth/start', {
      user: ALICE,
      body: { consentVersion: 'highlight-youtube-consent-v1' },
    });
    const url = new URL(String(started.body['authorizationUrl']));
    world.google.codes.set('code-two', {
      channelId: 'UC-two',
      challenge: url.searchParams.get('code_challenge') ?? '',
    });

    const answer = await world.call('POST', '/highlights/youtube/oauth/complete', {
      user: ALICE,
      body: { code: 'code-two', state: url.searchParams.get('state') ?? '' },
    });

    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(1);
  });
});
