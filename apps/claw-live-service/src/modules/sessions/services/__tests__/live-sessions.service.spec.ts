import {
  HttpStatus,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { LiveErrorCode } from '../../../../common/enums/live-error-code.enum';
import {
  LiveCapability,
  LiveMode,
  LivePlatform,
  LiveSessionState,
  LiveSourceKind,
} from '../../../../generated/prisma';
import { LiveSessionsService } from '../live-sessions.service';

const policy = { version: 4, config: {} };

function resolution(kind: LiveSourceKind, capability: LiveCapability) {
  return {
    sourceKind: kind,
    capability,
    sourceIdentity: 'id',
    accessScope: 'PUBLIC',
    normalizedUrl: 'https://x/live.m3u8?token=secret',
    declaredHost: 'x',
    embedUrl: kind === LiveSourceKind.YOUTUBE ? 'https://www.youtube-nocookie.com/embed/abc' : null,
    reasonCode: null,
    platform: kind === LiveSourceKind.YOUTUBE ? LivePlatform.YOUTUBE : null,
    chatEmbedUrl:
      kind === LiveSourceKind.YOUTUBE ? 'https://www.youtube.com/live_chat?v=abc' : null,
    watchUrl: kind === LiveSourceKind.YOUTUBE ? 'https://www.youtube.com/watch?v=abc' : '',
    embedNeedsParent: false,
    chatNeedsEmbedDomain: kind === LiveSourceKind.YOUTUBE,
    durationSeconds: capability === LiveCapability.RECORDED ? 754 : null,
  };
}

function setup(
  kind: LiveSourceKind = LiveSourceKind.HLS,
  capability: LiveCapability = LiveCapability.AUDIO_VISION,
) {
  const res = resolution(kind, capability);
  const stream = { id: 'stream1', sourceKind: kind, capability };
  const deps = {
    policies: { active: vi.fn().mockResolvedValue(policy) },
    sources: {
      resolve: vi.fn().mockResolvedValue(res),
      upsertStream: vi.fn().mockResolvedValue(stream),
    },
    coordinator: {
      attach: vi.fn().mockResolvedValue({ runId: 'run1', created: true }),
      assignCaptureSession: vi.fn(),
    },
    sessions: {
      create: vi.fn(async ({ data, ...input }: Record<string, unknown>) => ({
        id: 'sess1',
        runId: null,
        ...(data as object),
        ...input,
      })),
      findOwned: vi.fn(),
      approve: vi.fn(),
      updateLanguage: vi.fn(),
      switchRun: vi.fn(),
      findStreamCapability: vi.fn().mockResolvedValue(capability),
      createWithinLimit: vi.fn(),
      isStillWatching: vi.fn().mockResolvedValue(false),
    },
    admission: {
      limitReached: vi.fn(),
      assertProcessingAllowed: vi.fn(),
      assertAttestation: vi.fn(),
      assertLimits: vi.fn(),
      assertCapacity: vi.fn(),
      assertMayStart: vi.fn(),
    },
    heartbeats: { beat: vi.fn().mockResolvedValue({ state: LiveSessionState.ACTIVE }) },
    presence: { touch: vi.fn(), remove: vi.fn() },
    detacher: {
      detach: vi.fn().mockResolvedValue(true),
      settleRemainder: vi.fn(),
      leaveRun: vi.fn(),
    },
    closeTokens: { issue: vi.fn().mockReturnValue('tok'), verify: vi.fn() },
    presenter: { usage: vi.fn().mockResolvedValue({ billedSeconds: 0 }) },
    billing: { usage: vi.fn().mockResolvedValue({ freeSecondsUsed: 0, freeSecondsTotal: 1800 }) },
    access: {
      requireNewWork: vi.fn().mockResolvedValue({
        planSlug: 'pro',
        limits: { recordedVideoMaxSeconds: 10_800, maxConcurrentSessions: 3 },
        recordedLengthCappedByPlan: false,
      }),
      runningDecision: vi.fn().mockResolvedValue({ allowed: true, reason: null }),
    },
  };
  // An analysed session is written under the concurrency limit; the row is the same.
  deps.sessions.createWithinLimit.mockImplementation((data: Record<string, unknown>) =>
    deps.sessions.create(data),
  );
  const service = new LiveSessionsService(
    deps.policies as never,
    deps.sources as never,
    deps.coordinator as never,
    deps.sessions as never,
    deps.admission as never,
    deps.heartbeats as never,
    deps.presence as never,
    deps.detacher as never,
    deps.closeTokens as never,
    deps.presenter as never,
    deps.billing as never,
    deps.access as never,
  );
  return { service, ...deps };
}

const body = {
  url: 'https://x/live.m3u8',
  language: 'en',
  mode: LiveMode.AUDIO,
  attestRights: true,
  summarize: false,
};

describe('LiveSessionsService', () => {
  it('asks the money limit once for a new watch', async () => {
    const { service, admission, sessions } = setup();
    await service.create('u1', body);
    expect(sessions.isStillWatching).toHaveBeenCalledWith('u1', 'stream1', expect.any(Date));
    expect(admission.assertMayStart).toHaveBeenCalledWith('u1');
  });

  it('never asks again when a running watch is reloaded', async () => {
    const { service, admission, sessions } = setup();
    sessions.isStillWatching.mockResolvedValue(true);
    admission.assertMayStart.mockRejectedValue(new Error('limit reached'));
    await expect(service.create('u1', body)).resolves.toMatchObject({
      sessionId: 'sess1',
    });
    expect(admission.assertMayStart).not.toHaveBeenCalled();
    const since = sessions.isStillWatching.mock.calls[0]?.[2] as Date;
    expect(Date.now() - since.getTime()).toBeLessThan(31_000);
  });

  it('resolve never echoes the (possibly private) URL', async () => {
    const { service } = setup();
    const view = await service.resolve('https://x/live.m3u8?token=secret', 'u1');
    expect(JSON.stringify(view)).not.toContain('secret');
    expect(view).toEqual({
      sourceKind: LiveSourceKind.HLS,
      capability: LiveCapability.AUDIO_VISION,
      embedUrl: null,
      reasonCode: null,
      platform: null,
      chatEmbedUrl: null,
      watchUrl: '',
      embedNeedsParent: false,
      chatNeedsEmbedDomain: false,
      durationSeconds: null,
    });
  });

  it('starts a one-click summary of a recorded video on its own SUMMARY run, with its media start', async () => {
    const { service, sources, sessions } = setup(LiveSourceKind.PLATFORM, LiveCapability.RECORDED);
    Object.assign(sessions, {
      findRun: vi.fn().mockResolvedValue({ startedAt: new Date(1_700_000_000_000) }),
    });
    const view = await service.create('u1', { ...body, summarize: true });
    expect(sources.upsertStream).toHaveBeenCalledWith(
      expect.objectContaining({ accessScope: 'SUMMARY:u1', capability: LiveCapability.RECORDED }),
    );
    expect(sessions.create).toHaveBeenCalledWith(expect.objectContaining({ summary: true }));
    expect(view).toMatchObject({ summary: true, mediaStartAt: 1_700_000_000_000 });
  });

  it('refuses a one-click summary of anything but a recorded video', async () => {
    const { service, sessions } = setup(LiveSourceKind.PLATFORM, LiveCapability.SERVER_PULL);
    await expect(service.create('u1', { ...body, summarize: true })).rejects.toThrow(
      'LIVE_SUMMARY_NEEDS_RECORDED',
    );
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it('records a LINK_ONLY platform as UNSUPPORTED with no run, no admission and no billing', async () => {
    const { service, sessions, coordinator, admission, billing } = setup(
      LiveSourceKind.PLATFORM,
      LiveCapability.LINK_ONLY,
    );
    const view = await service.create('u1', body);
    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ state: LiveSessionState.UNSUPPORTED }),
    );
    expect(coordinator.attach).not.toHaveBeenCalled();
    expect(admission.assertLimits).not.toHaveBeenCalled();
    expect(billing.usage).not.toHaveBeenCalled();
    expect(view).toMatchObject({ state: LiveSessionState.UNSUPPORTED, runId: null });
  });

  it('attaches a BROWSER_CAPTURE session to an AUDIO run it owns, with the platform fields', async () => {
    const { service, sessions, coordinator } = setup(
      LiveSourceKind.YOUTUBE,
      LiveCapability.BROWSER_CAPTURE,
    );
    const view = await service.create('u1', { ...body, mode: LiveMode.AUDIO_VISION });
    expect(coordinator.attach).toHaveBeenCalledWith({ streamId: 'stream1', mode: LiveMode.AUDIO });
    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'run1',
        mode: LiveMode.AUDIO,
        state: LiveSessionState.ACTIVE,
      }),
    );
    expect(coordinator.assignCaptureSession).toHaveBeenCalledWith('run1', 'sess1');
    expect(view).toMatchObject({
      capability: LiveCapability.BROWSER_CAPTURE,
      platform: LivePlatform.YOUTUBE,
      chatEmbedUrl: 'https://www.youtube.com/live_chat?v=abc',
      watchUrl: 'https://www.youtube.com/watch?v=abc',
      embedNeedsParent: false,
      chatNeedsEmbedDomain: true,
      playbackUrl: null,
    });
  });

  it('keeps a capture session on AUDIO when the viewer asks for another mode', async () => {
    const { service, sessions, coordinator } = setup(
      LiveSourceKind.YOUTUBE,
      LiveCapability.BROWSER_CAPTURE,
    );
    sessions.findOwned.mockResolvedValue({
      id: 'sess1',
      streamId: 'stream1',
      state: LiveSessionState.ACTIVE,
      mode: LiveMode.AUDIO,
      language: 'en',
      runId: 'run1',
    });
    await service.update('sess1', 'u1', { mode: LiveMode.AUDIO_VISION });
    expect(coordinator.attach).not.toHaveBeenCalled();
    expect(sessions.switchRun).not.toHaveBeenCalled();
  });

  it('records a PLAYER_ONLY source as UNSUPPORTED with no run and no admission/billing', async () => {
    const { service, sessions, coordinator, admission } = setup(
      LiveSourceKind.YOUTUBE,
      LiveCapability.PLAYER_ONLY,
    );
    const view = await service.create('u1', body);
    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ state: LiveSessionState.UNSUPPORTED, policyVersion: 4 }),
    );
    expect(sessions.create.mock.calls[0]?.[0]).not.toHaveProperty('runId');
    expect(coordinator.attach).not.toHaveBeenCalled();
    expect(admission.assertCapacity).not.toHaveBeenCalled();
    expect(view).toMatchObject({
      state: LiveSessionState.UNSUPPORTED,
      playbackUrl: null,
      embedUrl: expect.stringContaining('youtube-nocookie'),
    });
  });

  it('creates an ACTIVE session on the attached run with the playback proxy URL and a close token', async () => {
    const { service, sessions, coordinator, presence } = setup();
    const view = await service.create('u1', body);
    expect(coordinator.attach).toHaveBeenCalledWith({ streamId: 'stream1', mode: LiveMode.AUDIO });
    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 'run1',
        state: LiveSessionState.ACTIVE,
        rightsAttestedAt: expect.any(Date),
      }),
    );
    expect(presence.touch).toHaveBeenCalledWith('run1', 'sess1', expect.any(Number));
    expect(view).toMatchObject({
      sessionId: 'sess1',
      streamId: 'stream1',
      playbackUrl: '/api/v1/live/streams/stream1/hls/index.m3u8',
      closeToken: 'tok',
    });
  });

  it('starts in CREDITS_REQUIRED when no free seconds are left', async () => {
    const { service, sessions, billing } = setup();
    billing.usage.mockResolvedValue({ freeSecondsUsed: 1800, freeSecondsTotal: 1800 });
    await service.create('u1', body);
    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ state: LiveSessionState.CREDITS_REQUIRED }),
    );
  });

  it('stops before attaching when attestation, limits or capacity refuse', async () => {
    const attest = setup();
    attest.admission.assertAttestation.mockImplementation(() => {
      throw new UnprocessableEntityException({
        errorCode: LiveErrorCode.LIVE_RIGHTS_ATTESTATION_REQUIRED,
      });
    });
    await expect(
      attest.service.create('u1', { ...body, attestRights: false }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(attest.coordinator.attach).not.toHaveBeenCalled();

    const capacity = setup();
    capacity.admission.assertCapacity.mockRejectedValue(
      new ServiceUnavailableException({ errorCode: LiveErrorCode.CAPACITY }),
    );
    await expect(capacity.service.create('u1', body)).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
    expect(capacity.coordinator.attach).not.toHaveBeenCalled();
    expect(capacity.sessions.create).not.toHaveBeenCalled();
  });

  it('returns 404 for a session the caller does not own', async () => {
    const { service, sessions } = setup();
    sessions.findOwned.mockResolvedValue(null);
    await expect(service.heartbeat('other', 'u1', {} as never)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
    await expect(service.close('other', 'u1')).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });

  it('approves paid credits with an optional cap and resumes a credits-stopped session', async () => {
    const { service, sessions } = setup();
    sessions.findOwned.mockResolvedValue({
      id: 'sess1',
      state: LiveSessionState.CREDITS_REQUIRED,
      language: 'en',
      runId: 'run1',
    });
    await service.approveCredits('sess1', 'u1', { spendingCapMicroUsd: 500_000 });
    expect(sessions.approve).toHaveBeenCalledWith('sess1', expect.any(Date), 500_000n, true);
  });

  it('switches run on a mode change: settle, attach new, leave old', async () => {
    const { service, sessions, detacher, coordinator, presence } = setup();
    sessions.findOwned.mockResolvedValue({
      id: 'sess1',
      streamId: 'stream1',
      state: LiveSessionState.ACTIVE,
      mode: LiveMode.AUDIO,
      language: 'en',
      runId: 'run-old',
    });
    coordinator.attach.mockResolvedValue({ runId: 'run-new', created: false });
    await service.update('sess1', 'u1', { mode: LiveMode.AUDIO_VISION, language: 'fr' });
    expect(sessions.updateLanguage).toHaveBeenCalledWith('sess1', 'fr');
    expect(detacher.settleRemainder).toHaveBeenCalledWith('sess1');
    expect(sessions.switchRun).toHaveBeenCalledWith('sess1', LiveMode.AUDIO_VISION, 'run-new');
    expect(presence.remove).toHaveBeenCalledWith('run-old', 'sess1');
    expect(detacher.leaveRun).toHaveBeenCalledWith('run-old');
  });

  it('keeps a one-click summary on its run when the viewer asks for another mode', async () => {
    const { service, sessions, coordinator, detacher } = setup();
    sessions.findOwned.mockResolvedValue({
      id: 'sess1',
      userId: 'u1',
      streamId: 'stream1',
      runId: 'run1',
      mode: LiveMode.AUDIO,
      state: LiveSessionState.ACTIVE,
      summary: true,
      language: 'en',
    });
    await service.update('sess1', 'u1', { mode: LiveMode.AUDIO_VISION });
    expect(detacher.settleRemainder).not.toHaveBeenCalled();
    expect(coordinator.attach).not.toHaveBeenCalled();
    expect(sessions.switchRun).not.toHaveBeenCalled();
  });

  it('refuses to update a closed session', async () => {
    const { service, sessions } = setup();
    sessions.findOwned.mockResolvedValue({ id: 'sess1', state: LiveSessionState.DETACHED });
    await expect(service.update('sess1', 'u1', { language: 'fr' })).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });

  describe('closeWithToken (sendBeacon)', () => {
    it('rejects a missing or invalid token (401)', async () => {
      const { service, closeTokens } = setup();
      closeTokens.verify.mockReturnValue(null);
      await expect(
        service.closeWithToken('sess1', { body: { token: 'bad' } } as never),
      ).rejects.toMatchObject({
        status: HttpStatus.UNAUTHORIZED,
      });
      await expect(
        service.closeWithToken('sess1', { body: {}, readable: false } as never),
      ).rejects.toMatchObject({
        status: HttpStatus.UNAUTHORIZED,
      });
    });

    it('closes the session named by a valid token, scoped to its owner', async () => {
      const { service, closeTokens, sessions, detacher } = setup();
      closeTokens.verify.mockReturnValue({
        sessionId: 'sess1',
        userId: 'u1',
        expiresAt: Date.now() + 1000,
      });
      sessions.findOwned.mockResolvedValue({ id: 'sess1', state: LiveSessionState.ACTIVE });
      await expect(
        service.closeWithToken('sess1', { body: { token: 'ok' } } as never),
      ).resolves.toEqual({ closed: true });
      expect(closeTokens.verify).toHaveBeenCalledWith('ok', 'sess1');
      expect(sessions.findOwned).toHaveBeenCalledWith('sess1', 'u1');
      expect(detacher.detach).toHaveBeenCalled();
    });
  });
});
