import {
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';

import { ConnectChoiceKind } from '../../../../common/enums/connect-choice.enum';
import { ConnectRequestState } from '../../../../common/enums/connect-request-status.enum';
import { ConnectNextStep } from '../../../../common/enums/connect-state.enum';
import {
  GIT_ENTRY,
  INSTALL_ID,
  installOf,
  NOW,
  OTHER_USER,
  PUBLIC_ENTRY,
  REQUEST_ID,
  rowOf,
  SETTINGS,
  USER,
} from '../../__tests__/connect-fixtures';
import { ConnectRequestsService } from '../connect-requests.service';

function build() {
  const requests = {
    findOwned: vi.fn().mockResolvedValue(rowOf()),
    open: vi.fn().mockResolvedValue(rowOf()),
    listPending: vi.fn().mockResolvedValue([]),
    decide: vi.fn().mockResolvedValue(true),
    attachInstall: vi.fn().mockResolvedValue(undefined),
    markConnectedForSlugs: vi.fn().mockResolvedValue(0),
    markExpired: vi.fn().mockResolvedValue(undefined),
    suppressedSlugs: vi.fn().mockResolvedValue(new Set<string>()),
  };
  const platforms = { installsOf: vi.fn().mockResolvedValue([]) };
  const candidates = { entry: vi.fn().mockResolvedValue(GIT_ENTRY) };
  const flow = {
    begin: vi.fn().mockResolvedValue({
      nextStep: ConnectNextStep.SIGN_IN,
      installId: INSTALL_ID,
      signIn: {
        authorizeUrl: 'https://example.com/oauth/authorize?state=s',
        cookie: { name: 'c', value: 'v', maxAgeMs: 1000 },
      },
    }),
  };
  const settings = {
    load: vi.fn().mockResolvedValue(SETTINGS),
  };
  const planGate = { resolveInstallCap: vi.fn().mockResolvedValue(null) };
  const service = new ConnectRequestsService(
    requests as never,
    platforms as never,
    candidates as never,
    flow as never,
    settings as never,
    planGate as never,
  );
  return { service, requests, platforms, candidates, flow, settings, planGate };
}

const CREATE = { userId: USER, slug: 'git-host', conversationId: 'thread-1', surface: 'chat' };

describe('ConnectRequestsService.create', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('raises one card for a platform the user has not installed', async () => {
    const { service, requests } = build();

    const view = await service.create(CREATE);

    expect(view.state).toBe(ConnectRequestState.PENDING);
    expect(view.request?.slug).toBe('git-host');
    expect(requests.open.mock.calls[0]?.[0]).toMatchObject({
      userId: USER,
      slug: 'git-host',
      conversationId: 'thread-1',
      reason: 'NEEDS_INSTALL',
    });
    // The deadline is the admin setting (10 minutes), not a constant of the caller.
    expect(requests.open.mock.calls[0]?.[0].expiresAt).toEqual(new Date(NOW.getTime() + 600_000));
  });

  it('says NEEDS_ACCOUNT when the platform is installed but not signed in', async () => {
    const { service, requests, platforms } = build();
    platforms.installsOf.mockResolvedValue([installOf('git-host')]);

    await service.create(CREATE);

    expect(requests.open.mock.calls[0]?.[0].reason).toBe('NEEDS_ACCOUNT');
  });

  it('raises no card when the user is already connected', async () => {
    const { service, requests, platforms } = build();
    platforms.installsOf.mockResolvedValue([installOf('git-host', { hasCredential: true })]);

    await expect(service.create(CREATE)).resolves.toEqual({
      state: ConnectRequestState.CONNECTED,
      request: null,
      installId: INSTALL_ID,
    });
    expect(requests.open).not.toHaveBeenCalled();
  });

  it('refuses when the master switch is off', async () => {
    const { service, settings, requests } = build();
    settings.load.mockResolvedValue({ ...SETTINGS, autoSuggest: false });

    await expect(service.create(CREATE)).rejects.toBeInstanceOf(ConflictException);
    expect(requests.open).not.toHaveBeenCalled();
  });

  it('does not ask again for a platform the user said not now or never to', async () => {
    const { service, requests } = build();
    requests.suppressedSlugs.mockResolvedValue(new Set(['git-host']));

    await expect(service.create(CREATE)).rejects.toBeInstanceOf(ConflictException);
    expect(requests.suppressedSlugs).toHaveBeenCalledWith(USER, 'thread-1');
  });

  it('never raises a card for a public platform that needs no account', async () => {
    const { service, candidates } = build();
    candidates.entry.mockResolvedValue(PUBLIC_ENTRY);

    await expect(service.create({ ...CREATE, slug: 'weather' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('answers 404 for a platform that is not in the catalog', async () => {
    const { service, candidates } = build();
    candidates.entry.mockResolvedValue(null);

    await expect(service.create(CREATE)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('stores nothing when the plan does not allow plugins', async () => {
    const { service, planGate, requests } = build();
    planGate.resolveInstallCap.mockRejectedValue(new ForbiddenException());

    await expect(service.create(CREATE)).rejects.toBeInstanceOf(ForbiddenException);
    expect(requests.open).not.toHaveBeenCalled();
  });
});

describe('ConnectRequestsService.decide', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers 404 for another user's request and touches nothing", async () => {
    const { service, requests, flow } = build();
    requests.findOwned.mockResolvedValue(null);

    await expect(
      service.decide(OTHER_USER, REQUEST_ID, { choice: ConnectChoiceKind.CONNECT }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(requests.findOwned).toHaveBeenCalledWith(OTHER_USER, REQUEST_ID);
    expect(flow.begin).not.toHaveBeenCalled();
    expect(requests.decide).not.toHaveBeenCalled();
  });

  it('Connect starts the sign-in, keeps the request open and hands back the cookie', async () => {
    const { service, requests, flow } = build();

    const { view, signIn } = await service.decide(USER, REQUEST_ID, {
      choice: ConnectChoiceKind.CONNECT,
    });

    expect(flow.begin).toHaveBeenCalledTimes(1);
    expect(view.nextStep).toBe(ConnectNextStep.SIGN_IN);
    expect(view.authorizeUrl).toContain('https://example.com/');
    expect(view.installId).toBe(INSTALL_ID);
    expect(signIn?.cookie.name).toBe('c');
    expect(requests.attachInstall).toHaveBeenCalledWith(USER, REQUEST_ID, INSTALL_ID);
    expect(requests.decide).not.toHaveBeenCalled();
  });

  it('Connect closes the request at once when nothing more is needed', async () => {
    const { service, requests, flow } = build();
    flow.begin.mockResolvedValue({ nextStep: ConnectNextStep.CONNECTED, installId: INSTALL_ID });

    await service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.CONNECT });

    expect(requests.decide).toHaveBeenCalledWith(
      expect.objectContaining({ status: ConnectRequestState.CONNECTED, installId: INSTALL_ID }),
    );
  });

  it('Connect is refused when the plan does not allow the install', async () => {
    const { service, planGate, flow } = build();
    planGate.resolveInstallCap.mockRejectedValue(new ForbiddenException());

    await expect(
      service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.CONNECT }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(flow.begin).not.toHaveBeenCalled();
  });

  it('Not now declines without remembering "never"', async () => {
    const { service, requests } = build();
    requests.findOwned
      .mockResolvedValueOnce(rowOf())
      .mockResolvedValue(rowOf({ status: ConnectRequestState.DECLINED }));

    const { view } = await service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.NOT_NOW });

    expect(requests.decide).toHaveBeenCalledWith(
      expect.objectContaining({ status: ConnectRequestState.DECLINED, neverSuggest: false }),
    );
    expect(view.state).toBe(ConnectRequestState.DECLINED);
  });

  it('"Do not suggest again" is stored on the row', async () => {
    const { service, requests } = build();
    requests.findOwned
      .mockResolvedValueOnce(rowOf())
      .mockResolvedValue(rowOf({ status: ConnectRequestState.DECLINED, neverSuggest: true }));

    await service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.NEVER_SUGGEST });

    expect(requests.decide).toHaveBeenCalledWith(
      expect.objectContaining({ status: ConnectRequestState.DECLINED, neverSuggest: true }),
    );
  });

  it('an expired request is 410 and is closed', async () => {
    const { service, requests } = build();
    requests.findOwned.mockResolvedValue(rowOf({ expiresAt: new Date(NOW.getTime() - 1) }));

    await expect(
      service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.CONNECT }),
    ).rejects.toBeInstanceOf(GoneException);
    expect(requests.markExpired).toHaveBeenCalledWith(USER, REQUEST_ID, NOW);
  });

  it('the same answer twice is clean; a different one is a conflict', async () => {
    const { service, requests } = build();
    requests.findOwned.mockResolvedValue(rowOf({ status: ConnectRequestState.DECLINED }));

    await expect(
      service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.NOT_NOW }),
    ).resolves.toBeDefined();
    await expect(
      service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.CONNECT }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('two answers racing produce one winner: the loser reads the stored result', async () => {
    const { service, requests } = build();
    requests.decide.mockResolvedValue(false);
    requests.findOwned
      .mockResolvedValueOnce(rowOf())
      .mockResolvedValue(rowOf({ status: ConnectRequestState.DECLINED }));

    await expect(
      service.decide(USER, REQUEST_ID, { choice: ConnectChoiceKind.NOT_NOW }),
    ).resolves.toBeDefined();
  });
});

describe('ConnectRequestsService.wait and settle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('turns an open request into CONNECTED when the sign-in finished somewhere else', async () => {
    const { service, requests, platforms } = build();
    requests.listPending.mockResolvedValue([rowOf()]);
    platforms.installsOf.mockResolvedValue([installOf('git-host', { hasCredential: true })]);
    requests.findOwned.mockResolvedValue(
      rowOf({ status: ConnectRequestState.CONNECTED, installId: INSTALL_ID }),
    );

    const view = await service.wait(USER, REQUEST_ID, 5_000);

    expect(requests.markConnectedForSlugs).toHaveBeenCalledWith(
      USER,
      new Map([['git-host', INSTALL_ID]]),
      NOW,
    );
    expect(view.status).toBe(ConnectRequestState.CONNECTED);
  });

  it('returns PENDING after the bounded wait and never loops forever', async () => {
    const { service } = build();

    const pending = service.wait(USER, REQUEST_ID, 2_500);
    await vi.advanceTimersByTimeAsync(3_000);

    await expect(pending).resolves.toMatchObject({ status: ConnectRequestState.PENDING });
  });

  it('waits the admin connections.waitPollMs between two reads, not a fixed second', async () => {
    const { service, settings, requests } = build();
    settings.load.mockResolvedValue({ ...SETTINGS, waitPollMs: 250 });

    const pending = service.wait(USER, REQUEST_ID, 1_000);
    await vi.advanceTimersByTimeAsync(1_100);
    await pending;

    // 1000 ms of waiting in 250 ms steps: five reads of the request (the first, then one per pause).
    expect(requests.findOwned).toHaveBeenCalledTimes(5);
  });

  it('hands the browser the admin timings of the card', async () => {
    const { service } = build();

    await expect(service.clientTiming()).resolves.toEqual(SETTINGS.clientTiming);
  });

  it("answers 404 when waiting on another user's request", async () => {
    const { service, requests } = build();
    requests.findOwned.mockResolvedValue(null);

    await expect(service.wait(OTHER_USER, REQUEST_ID, 0)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("lists only the caller's open cards for a conversation (the reload path)", async () => {
    const { service, requests } = build();
    requests.listPending.mockResolvedValue([rowOf()]);

    const cards = await service.listPending(USER, 'thread-1');

    expect(requests.listPending).toHaveBeenLastCalledWith(USER, NOW, 20, 'thread-1');
    expect(cards).toHaveLength(1);
    expect(cards[0]?.options).toEqual({ connect: true, notNow: true, neverSuggest: true });
  });
});
