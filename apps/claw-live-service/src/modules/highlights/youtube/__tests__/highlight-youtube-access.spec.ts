// YouTube publishing behind the Highlight feature-access rule (design 19): connect, publish, retry,
// visibility and the check before any byte is sent are new work; listing and disconnecting channels
// and cancelling uploads stay open. The real youtube module runs against the fake Google.

import { FeatureAccessState, HIGHLIGHT_YOUTUBE_CONSENT_VERSION } from '@claw/shared-types';

import { ALICE, YoutubeHarness } from './support/youtube-harness';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => false,
}));

let world: YoutubeHarness;

beforeEach(async () => {
  world = await YoutubeHarness.start();
  await world.configureApp();
});

afterEach(async () => {
  await world.stop();
});

/** Alice's finished job with one clip already queued for her channel. */
async function queuedUpload(): Promise<{
  clipId: string;
  publicationId: string;
  accountId: string;
}> {
  const account = world.linkChannel(ALICE);
  const accountId = String(account['id']);
  const { clipIds } = world.seedJob(ALICE);
  const clipId = clipIds[0]!;
  const queued = await world.publish(ALICE, clipId, accountId);
  expect(queued.status).toBeLessThan(300);
  const publicationId = String((queued.body['items'] as Array<{ id: string }>)[0]?.id);
  return { clipId, publicationId, accountId };
}

const start = () =>
  world.call('POST', '/highlights/youtube/oauth/start', {
    user: ALICE,
    body: { consentVersion: HIGHLIGHT_YOUTUBE_CONSENT_VERSION },
  });

const cases: Array<[string, () => void, number, string]> = [
  [
    'the role does not grant it',
    () => world.permissions.set(ALICE, []),
    403,
    'FEATURE_NOT_PERMITTED',
  ],
  [
    'the plan locks it',
    () => world.planStates.set(ALICE, FeatureAccessState.LOCKED),
    403,
    'FEATURE_NOT_IN_PLAN',
  ],
  [
    'the account service is down',
    () => (world.isAuthDown = true),
    503,
    'FEATURE_ACCESS_UNAVAILABLE',
  ],
];

describe.each(cases)('when %s', (_name, refuse, status, errorCode) => {
  it('refuses connect, publish, retry and visibility', async () => {
    const { clipId, publicationId, accountId } = await queuedUpload();
    Object.assign(world.db.highlightPublication.rows[0]!, { status: 'FAILED', activeKey: null });
    refuse();

    const answers = [
      await start(),
      await world.call('POST', '/highlights/youtube/oauth/complete', {
        user: ALICE,
        body: { code: 'code', state: 'a'.repeat(43) },
      }),
      await world.publish(ALICE, clipId, accountId, 'key-2'),
      await world.call('POST', `/highlights/publications/${publicationId}/retry`, {
        user: ALICE,
        body: {},
      }),
      await world.call('POST', `/highlights/publications/${publicationId}/visibility`, {
        user: ALICE,
        body: { visibility: 'PUBLIC' },
      }),
    ];

    for (const answer of answers) {
      expect([answer.status, answer.body['errorCode']]).toEqual([status, errorCode]);
    }
    expect(world.db.highlightPublication.rows).toHaveLength(1);
  });

  it('keeps listing channels, cancelling uploads and disconnecting open', async () => {
    const { publicationId, accountId } = await queuedUpload();
    refuse();

    expect((await world.call('GET', '/highlights/youtube/accounts', { user: ALICE })).status).toBe(
      200,
    );
    expect(
      (
        await world.call('POST', `/highlights/publications/${publicationId}/cancel`, {
          user: ALICE,
        })
      ).status,
    ).toBe(200);
    expect(
      (await world.call('DELETE', `/highlights/youtube/accounts/${accountId}`, { user: ALICE }))
        .status,
    ).toBe(204);
  });
});

describe('the check before any byte is sent', () => {
  it('fails an upload whose owner’s plan no longer includes Highlights', async () => {
    await queuedUpload();
    world.planStates.set(ALICE, FeatureAccessState.HIDDEN);

    await world.tick();

    expect(world.db.highlightPublication.rows[0]).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_PLAN_NOT_ALLOWED',
    });
    expect(world.google.sessions).toHaveLength(0);
  });

  it('waits, and sends nothing, while access cannot be checked', async () => {
    await queuedUpload();
    world.isAuthDown = true;

    await world.tick();

    const [row] = world.db.highlightPublication.rows;
    expect(row?.['status']).not.toBe('FAILED');
    expect(row?.['errorCode'] ?? null).toBeNull();
    expect(world.google.sessions).toHaveLength(0);
  });
});
