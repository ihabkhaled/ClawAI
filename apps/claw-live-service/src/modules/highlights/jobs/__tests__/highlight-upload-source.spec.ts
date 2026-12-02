// The video-file source through the jobs package (ADR-254): the estimate and the create call read
// the same signed claims, an upload is not a platform, a used or foreign file is refused, the job
// row and its views say UPLOAD and carry no file name and no watch link.

import { HighlightAspect, HighlightErrorCode, HighlightSourceKind } from '@claw/shared-types';

import { HighlightQuoteService } from '../services/highlight-quote.service';
import { toHighlightNewJob } from '../utilities/highlight-new-job.utility';
import { toHighlightJobSummary } from '../utilities/highlight-job-view.utility';

const CONFIG = {
  deniedPlatforms: ['DISCORD'],
  minPickedModels: 3,
  maxPickedModels: 5,
  minVisionModels: 0,
  minClipMs: 15_000,
  maxClipMs: 180_000,
  fileSourceEnabled: undefined as boolean | undefined,
};
const PLAN = { maxSourceSeconds: 1800, maxClips: 5, enabled: true };
const caller = () => ({
  policy: { version: 7, config: CONFIG },
  planSlug: 'free',
  plan: PLAN,
  isAdmin: false,
  decision: { allowed: true },
});
const settings = {
  outputLanguage: 'en',
  aspect: HighlightAspect.PORTRAIT,
  clipCount: 2,
  clipMinMs: 20_000,
  clipMaxMs: 60_000,
  categories: [],
  userNote: '',
};
const models = [1, 2, 3].map((n) => ({ provider: 'p', model: `m${String(n)}` }));
const claims = (extra: Record<string, unknown> = {}) => ({
  userId: 'alice',
  sourceUrl: 'upload:up1',
  platform: 'DISCORD',
  watchUrl: 'upload:up1',
  sourceIdentity: 'a'.repeat(64),
  durationMs: 600_000,
  title: null,
  expiresAt: new Date(Date.now() + 60_000),
  upload: { uploadId: 'up1', sizeBytes: 123 },
  ...extra,
});
const estimate = { lowMicroUsd: 1n, highMicroUsd: 2n, sourceMinutes: 10, renditionCount: 2 };

function service(options: { claims?: unknown; usable?: boolean; withUploads?: boolean } = {}) {
  const uploads = { isUsable: vi.fn(() => Promise.resolve(options.usable ?? true)) };
  const instance = new HighlightQuoteService(
    {} as never,
    { readProbeToken: vi.fn(() => options.claims ?? claims()) } as never,
    {
      admitPicks: vi.fn((_user: string, picks: Array<{ provider: string; model: string }>) =>
        Promise.resolve(picks.map((pick) => ({ ...pick, supportsVision: false, refusal: null }))),
      ),
    } as never,
    { estimate: vi.fn(() => Promise.resolve(estimate)) } as never,
    options.withUploads === false ? undefined : (uploads as never),
  );
  return { instance, uploads };
}
const quote = (instance: HighlightQuoteService) =>
  instance.quote('alice', { probeToken: 't', settings, models } as never, caller() as never);

describe('quoting a video file', () => {
  it('is not a platform: a denied placeholder platform does not refuse a file', async () => {
    const { instance, uploads } = service();
    const quoted = await quote(instance);
    expect(quoted.claims.upload).toEqual({ uploadId: 'up1', sizeBytes: 123 });
    expect(uploads.isUsable).toHaveBeenCalledWith('alice', 'up1');
  });

  it('still refuses a LINK on a denied platform', async () => {
    const link = claims({ upload: undefined, platform: 'DISCORD', sourceUrl: 'https://x.test/v' });
    await expect(quote(service({ claims: link }).instance)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
    const allowed = claims({ upload: undefined, platform: 'KICK' });
    await expect(quote(service({ claims: allowed }).instance)).resolves.toBeDefined();
  });

  it('is refused while the file-source switch is off, whatever token the user holds', async () => {
    CONFIG.fileSourceEnabled = false;
    await expect(quote(service().instance)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_FILE_SOURCE_DISABLED,
    });
    CONFIG.fileSourceEnabled = undefined;
  });

  it("is refused when the file is gone, not the user's, or already taken by a job", async () => {
    await expect(quote(service({ usable: false }).instance)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_PROBE_TOKEN_INVALID,
    });
  });

  it('is unavailable where there is no upload package', async () => {
    await expect(quote(service({ withUploads: false }).instance)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED,
    });
  });

  it('is judged by the same plan length as a link', async () => {
    const long = claims({ durationMs: 2000 * 1000 });
    await expect(quote(service({ claims: long }).instance)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    });
  });
});

describe('the job row and its views', () => {
  const quoted = (extra: Record<string, unknown> = {}) =>
    ({
      quote: { claims: claims(extra), settings: { ...settings, userNote: null }, estimate },
      caller: caller(),
      requestHash: 'h',
      publish: { visibility: 'PRIVATE', autoUpload: false },
      youtubeAccountId: null,
      approvedMaxMicroUsd: 5,
    }) as never;

  it('stores UPLOAD and the upload id, and nothing like a link', () => {
    const data = toHighlightNewJob(quoted());
    expect(data).toMatchObject({
      sourceKind: HighlightSourceKind.UPLOAD,
      sourceUploadId: 'up1',
      sourceUrl: 'upload:up1',
      watchUrl: 'upload:up1',
      title: null,
    });
  });

  it('leaves a link job without a source kind (the column default is LINK)', () => {
    const data = toHighlightNewJob(quoted({ upload: undefined, sourceUrl: 'https://x.test/v' }));
    expect(data).not.toHaveProperty('sourceKind');
    expect(data).not.toHaveProperty('sourceUploadId');
  });

  const row = (extra: Record<string, unknown>) =>
    ({
      id: 'job1',
      status: 'COMPLETED',
      currentStage: null,
      progressPercent: 100,
      title: null,
      platform: 'DISCORD',
      watchUrl: 'upload:up1',
      sourceKind: 'UPLOAD',
      durationMs: 600_000,
      aspect: 'PORTRAIT',
      clipCount: 2,
      _count: { clips: 2 },
      chargedMicroUsd: 0n,
      approvedMaxMicroUsd: 0n,
      planSlug: 'free',
      pauseReason: null,
      failureCode: null,
      createdAt: new Date(),
      startedAt: null,
      finishedAt: null,
      sourceExpiresAt: null,
      clipsExpireAt: null,
      resultsWipedAt: null,
      ...extra,
    }) as never;

  it('says UPLOAD, an empty watch address and the source kind: the placeholder never leaves', () => {
    const view = toHighlightJobSummary(row({}), null);
    expect(view).toMatchObject({ platform: 'UPLOAD', watchUrl: '', sourceKind: 'UPLOAD' });
    expect(JSON.stringify(view)).not.toContain('DISCORD');
    expect(JSON.stringify(view)).not.toContain('upload:');
  });

  it('keeps a link job as it was', () => {
    const view = toHighlightJobSummary(
      row({
        sourceKind: 'LINK',
        platform: 'YOUTUBE',
        watchUrl: 'https://www.youtube.com/watch?v=x',
      }),
      null,
    );
    expect(view).toMatchObject({
      platform: 'YOUTUBE',
      watchUrl: 'https://www.youtube.com/watch?v=x',
      sourceKind: 'LINK',
    });
  });
});
