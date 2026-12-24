import { VideoShotStatus } from '../../../../generated/prisma';
import { VideoProjectRunnerManager } from '../video-project-runner.manager';
import { filmedRow, FIXED_NOW } from './support/in-memory-shot-store';

const PLAN_LIMIT = 'PROVIDER_COST_BUDGET_EXCEEDED';

function build(errorCodeAfterShots: string | null) {
  const row = filmedRow();
  const project = {
    id: 'p1',
    userId: 'u1',
    step: 'SHOTS',
    resumeCount: 0,
    startedAt: FIXED_NOW,
    stopRequestedAt: null,
    outputFileId: null,
    shots: [row],
  };
  const store = {
    claimLease: vi.fn(async () => true),
    findById: vi.fn(async () => project),
    advanceStep: vi.fn(async () => true),
    renewLease: vi.fn(async () => true),
    releaseLease: vi.fn(async () => undefined),
  };
  const shots = {
    run: vi.fn(async () => {
      Object.assign(row, { status: VideoShotStatus.FAILED, errorCode: errorCodeAfterShots });
      return 'DONE';
    }),
  };
  const audio = {
    makeVoice: vi.fn(async () => undefined),
    makeMusic: vi.fn(async () => undefined),
  };
  const assemble = { run: vi.fn(async () => ({ kind: 'STOP' })) };
  const finisher = { noVideo: vi.fn(async () => undefined), stop: vi.fn(async () => undefined) };
  const settings = { read: () => ({ leaseSeconds: 60, maxResumes: 3, jobTimeoutMinutes: 60 }) };
  const runner = new VideoProjectRunnerManager(
    store as never,
    settings as never,
    () => FIXED_NOW,
    shots as never,
    audio as never,
    assemble as never,
    finisher as never,
    { run: vi.fn(async () => 'DONE') } as never,
  );
  return { runner, audio, assemble, finisher };
}

describe('VideoProjectRunnerManager: monthly plan limit', () => {
  it('ends the project at once with the code, and pays for nothing more', async () => {
    const { runner, audio, assemble, finisher } = build(PLAN_LIMIT);
    await runner.run('p1');
    expect(finisher.noVideo).toHaveBeenCalledWith(expect.anything(), PLAN_LIMIT);
    expect(audio.makeVoice).not.toHaveBeenCalled();
    expect(audio.makeMusic).not.toHaveBeenCalled();
    expect(assemble.run).not.toHaveBeenCalled();
  });

  it('goes on after any other refusal', async () => {
    const { runner, audio, finisher } = build('VENDOR_REFUSED');
    await runner.run('p1');
    expect(audio.makeVoice).toHaveBeenCalledTimes(1);
    expect(finisher.noVideo).not.toHaveBeenCalled();
  });
});
