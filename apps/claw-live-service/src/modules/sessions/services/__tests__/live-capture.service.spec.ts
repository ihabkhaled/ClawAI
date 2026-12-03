import { HttpStatus } from '@nestjs/common';

import { LiveCapability, LiveSessionState } from '../../../../generated/prisma';
import { pcmToWav } from '../../../processing/utilities/wav.utility';
import { LiveScanRefusalReason } from '../../../file-scan/enums/live-scan-refusal-reason.enum';
import { LiveScanRefusalError } from '../../../file-scan/errors/live-scan-refusal.error';
import { LiveCaptureService } from '../live-capture.service';

const target = {
  sessionId: 'sess1',
  state: LiveSessionState.ACTIVE,
  capability: LiveCapability.BROWSER_CAPTURE,
  runId: 'run1',
  captureSessionId: 'sess1',
  lastHeartbeatAt: new Date(),
  startedAt: new Date(),
};
const wav = pcmToWav(Buffer.alloc(6 * 32_000), 16_000, 1);

function setup() {
  const targets = { findTarget: vi.fn().mockResolvedValue(target) };
  const capture = {
    claimRateSlot: vi.fn().mockResolvedValue(true),
    enqueue: vi.fn().mockResolvedValue(undefined),
  };
  const access = { requireRunning: vi.fn().mockResolvedValue(undefined) };
  // The scan itself is proven over HTTP in live-capture-scan.spec.ts; here the guard is a clean fake.
  const guard = { assertWav: vi.fn().mockResolvedValue(undefined) };
  return {
    service: new LiveCaptureService(
      targets as never,
      capture as never,
      access as never,
      guard as never,
    ),
    targets,
    capture,
    guard,
  };
}

describe('LiveCaptureService: the safety scan (G6)', () => {
  it('scans the chunk after every other check and before it is queued', async () => {
    const { service, capture, guard } = setup();
    const order: string[] = [];
    guard.assertWav.mockImplementation(() => {
      order.push('scan');
      return Promise.resolve();
    });
    capture.enqueue.mockImplementation(() => {
      order.push('queue');
      return Promise.resolve();
    });
    await service.ingest('sess1', 'u1', wav, String(Date.now() - 6000));
    expect(order).toEqual(['scan', 'queue']);
    expect(guard.assertWav).toHaveBeenCalledWith(wav);
  });

  it('422 invalid audio (no signature, no reason) when the scan refuses it, and nothing is queued', async () => {
    const { service, capture, guard } = setup();
    guard.assertWav.mockRejectedValue(new LiveScanRefusalError(LiveScanRefusalReason.REJECTED));
    await expect(
      service.ingest('sess1', 'u1', wav, String(Date.now() - 6000)),
    ).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      response: { message: 'Invalid audio chunk', errorCode: 'LIVE_CAPTURE_AUDIO_INVALID' },
    });
    expect(capture.enqueue).not.toHaveBeenCalled();
  });

  it('503 with its own code when the scan gave no verdict, and nothing is queued', async () => {
    const { service, capture, guard } = setup();
    guard.assertWav.mockRejectedValue(new LiveScanRefusalError(LiveScanRefusalReason.UNAVAILABLE));
    await expect(
      service.ingest('sess1', 'u1', wav, String(Date.now() - 6000)),
    ).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      response: expect.objectContaining({ errorCode: 'LIVE_CAPTURE_SCAN_UNAVAILABLE' }),
    });
    expect(capture.enqueue).not.toHaveBeenCalled();
  });

  it('an error that is not a refusal is not turned into a pass or a 422', async () => {
    const { service, capture, guard } = setup();
    guard.assertWav.mockRejectedValue(new Error('boom'));
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now() - 6000))).rejects.toThrow(
      'boom',
    );
    expect(capture.enqueue).not.toHaveBeenCalled();
  });

  it('never scans a chunk that failed an earlier check', async () => {
    const { service, capture, guard } = setup();
    capture.claimRateSlot.mockResolvedValue(false);
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).rejects.toBeDefined();
    capture.claimRateSlot.mockResolvedValue(true);
    await expect(
      service.ingest('sess1', 'u1', Buffer.from('not a wav'), String(Date.now())),
    ).rejects.toBeDefined();
    expect(guard.assertWav).not.toHaveBeenCalled();
  });
});

describe('LiveCaptureService', () => {
  it('queues a valid chunk with media time start..start+duration and answers accepted', async () => {
    const { service, capture, targets } = setup();
    const startAt = Date.now() - 6000;
    await expect(service.ingest('sess1', 'u1', wav, String(startAt))).resolves.toEqual({
      accepted: true,
    });
    expect(targets.findTarget).toHaveBeenCalledWith('sess1', 'u1');
    expect(capture.enqueue).toHaveBeenCalledWith('run1', { wav, startAt, endAt: startAt + 6000 });
  });

  it('404 for a session the caller does not own', async () => {
    const { service, targets, capture } = setup();
    targets.findTarget.mockResolvedValue(null);
    await expect(service.ingest('sess1', 'other', wav, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
    expect(capture.enqueue).not.toHaveBeenCalled();
  });

  it.each([[['a', 'b']], ['a string body'], [{ length: 1 }]])(
    '422 for a tampered body %j (never reads its length as audio)',
    async (body) => {
      const { service } = setup();
      await expect(
        service.ingest('sess1', 'u1', body as never, String(Date.now())),
      ).rejects.toMatchObject({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
      });
    },
  );

  it('accepts audio in GRACE (grace seconds are tracked like active ones)', async () => {
    const { service, targets } = setup();
    targets.findTarget.mockResolvedValue({ ...target, state: LiveSessionState.GRACE });
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).resolves.toEqual({
      accepted: true,
    });
  });

  it('409 when no heartbeat arrived for over 20 s (silent uploads would be unbilled)', async () => {
    const { service, targets } = setup();
    const stale = new Date(Date.now() - 25_000);
    targets.findTarget.mockResolvedValue({ ...target, lastHeartbeatAt: stale, startedAt: stale });
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
    });
  });

  it('accepts the first chunk of a just-started session before any heartbeat', async () => {
    const { service, targets } = setup();
    targets.findTarget.mockResolvedValue({
      ...target,
      lastHeartbeatAt: null,
      startedAt: new Date(),
    });
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).resolves.toEqual({
      accepted: true,
    });
  });

  it.each([
    LiveSessionState.DETACHED,
    LiveSessionState.EXHAUSTED,
    LiveSessionState.CREDITS_REQUIRED,
    LiveSessionState.PAUSED,
    LiveSessionState.CONNECTING,
    LiveSessionState.UNSUPPORTED,
  ])('409 when the session is %s', async (state) => {
    const { service, targets } = setup();
    targets.findTarget.mockResolvedValue({ ...target, state });
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: expect.objectContaining({ errorCode: 'LIVE_CAPTURE_SESSION_INACTIVE' }),
    });
  });

  it('422 when the source is not BROWSER_CAPTURE', async () => {
    const { service, targets } = setup();
    targets.findTarget.mockResolvedValue({ ...target, capability: LiveCapability.AUDIO_VISION });
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      response: expect.objectContaining({ errorCode: 'LIVE_CAPTURE_NOT_SUPPORTED' }),
    });
  });

  it('409 when another session owns the run audio, or there is no run', async () => {
    const { service, targets, capture } = setup();
    targets.findTarget.mockResolvedValueOnce({ ...target, captureSessionId: 'sess-other' });
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
      response: expect.objectContaining({ errorCode: 'LIVE_CAPTURE_SESSION_MISMATCH' }),
    });
    targets.findTarget.mockResolvedValueOnce({ ...target, runId: null, captureSessionId: null });
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
    });
    expect(capture.claimRateSlot).not.toHaveBeenCalled();
  });

  it('429 when a chunk arrives within 3 s of the previous one', async () => {
    const { service, capture } = setup();
    capture.claimRateSlot.mockResolvedValue(false);
    await expect(service.ingest('sess1', 'u1', wav, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
      response: expect.objectContaining({ errorCode: 'LIVE_CAPTURE_RATE_LIMITED' }),
    });
    expect(capture.claimRateSlot).toHaveBeenCalledWith('sess1');
    expect(capture.enqueue).not.toHaveBeenCalled();
  });

  it('413 for a body over 400 KB', async () => {
    const { service } = setup();
    await expect(
      service.ingest('sess1', 'u1', Buffer.alloc(400 * 1024 + 1), String(Date.now())),
    ).rejects.toMatchObject({ status: HttpStatus.PAYLOAD_TOO_LARGE });
  });

  it.each([
    ['a JSON body (wrong content type)', {}],
    ['an empty body', Buffer.alloc(0)],
    ['a non-WAV body', Buffer.from('not a wav file at all, just text')],
    ['a stereo WAV', pcmToWav(Buffer.alloc(2 * 64_000), 16_000, 2)],
  ])('422 for %s', async (_label, body) => {
    const { service, capture } = setup();
    await expect(service.ingest('sess1', 'u1', body, String(Date.now()))).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      response: expect.objectContaining({ errorCode: 'LIVE_CAPTURE_AUDIO_INVALID' }),
    });
    expect(capture.enqueue).not.toHaveBeenCalled();
  });

  it.each([undefined, 'soon', String(Date.now() - 5 * 60_000)])(
    '422 for a bad X-Chunk-Start-At (%s)',
    async (header) => {
      const { service } = setup();
      await expect(service.ingest('sess1', 'u1', wav, header)).rejects.toMatchObject({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        response: expect.objectContaining({ errorCode: 'LIVE_CAPTURE_CHUNK_TIME_INVALID' }),
      });
    },
  );
});
