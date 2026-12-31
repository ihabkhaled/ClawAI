import { beforeAll, describe, expect, it, vi } from 'vitest';

import { DeepJobStep } from '../enums/deep-job-step.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { internalStartDeepJobSchema } from '../dto/deep-job.dto';
import { DeepJobSliceManager } from '../managers/deep-job-slice.manager';
import { DeepDisclosureService } from '../services/deep-disclosure.service';
import { chatStartRequestOf } from '../utilities/deep-job-start-request.utility';

const TOPIC = `Who owns ${['jane.doe', 'example.com'].join('@')}?`;
const JOB = { id: 'job-1', userId: 'u1', topic: TOPIC, questions: [], focus: null };

beforeAll(() => {
  process.env['ENCRYPTION_KEY'] = 'ab'.repeat(32);
});

const build = (on = true) => {
  const repository = {
    record: vi.fn(async () => {}),
    findActive: vi.fn(async (): Promise<unknown> => null),
    findLatest: vi.fn(async (): Promise<unknown> => null),
    withdraw: vi.fn(async () => 1),
  };
  const service = new DeepDisclosureService(repository as never, { get: () => on } as never);
  return { repository, service };
};

describe('withdrawing consent', () => {
  it('marks the records of that owner and job', async () => {
    const { service, repository } = build();
    await service.withdraw({ id: 'job-1', userId: 'u1' }, new Date(0));
    expect(repository.withdraw).toHaveBeenCalledWith('job-1', 'u1', new Date(0));
  });

  it('stops dispatch of a flagged job even after the switch is turned off', async () => {
    const { service, repository } = build(false);
    repository.findLatest.mockResolvedValue({ withdrawnAt: new Date(0) });
    await expect(service.mayDispatch(JOB as never)).resolves.toBe(false);
  });

  it('leaves a job with no record alone while the switch is off', async () => {
    const { service } = build(false);
    await expect(service.mayDispatch(JOB as never)).resolves.toBe(true);
  });

  it('ends a slice as consent missing when consent is withdrawn while it runs', async () => {
    const unused = {} as never;
    const mayDispatch = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const slice = new DeepJobSliceManager(
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      undefined,
      undefined,
      undefined,
      undefined,
      { mayDispatch } as never,
    );
    Reflect.set(slice, 'step', async () => ({
      step: DeepJobStep.STOP,
      job: JOB,
      reason: DeepJobStopReason.SATURATED,
    }));
    await expect(slice.run({ job: JOB } as never)).resolves.toMatchObject({
      step: DeepJobStep.STOP,
      reason: DeepJobStopReason.CONSENT_MISSING,
    });
  });
});

describe('a start from chat', () => {
  const body = {
    userId: 'u1',
    threadId: 't1',
    userMessageId: 'm1',
    topic: TOPIC,
    focus: 'the owner',
    confirmedPaid: false,
    disclosureConsent: { revision: 'a'.repeat(64), locale: 'de' },
  };

  it('accepts the focus and the consent, and carries both', () => {
    const parsed = internalStartDeepJobSchema.parse(body);
    expect(chatStartRequestOf(parsed)).toMatchObject({
      focus: 'the owner',
      disclosureConsent: body.disclosureConsent,
    });
  });
});
