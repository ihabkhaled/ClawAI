import { beforeAll, describe, expect, it, vi } from 'vitest';

import { DeepDisclosureService } from '../services/deep-disclosure.service';
import { makeAdmission, startRequest } from './deep-admission-harness';

const TOPIC = `Who owns ${['jane.doe', 'example.com'].join('@')}?`;

beforeAll(() => {
  process.env['ENCRYPTION_KEY'] = 'ab'.repeat(32);
});

const build = (record = vi.fn(async () => {})) => {
  const disclosure = new DeepDisclosureService(
    { record, findActive: vi.fn(async () => null) } as never,
    { get: () => true } as never,
  );
  return { ...makeAdmission(disclosure), disclosure, record };
};

describe('starting a research with a flagged question', () => {
  it('writes nothing and holds nothing without consent', async () => {
    const t = build();
    await expect(t.service.start(startRequest({ topic: TOPIC }))).rejects.toMatchObject({
      code: 'DEEP_DISCLOSURE_CONSENT_REQUIRED',
    });
    expect(t.store.all()).toEqual([]);
    expect(t.allowance.admit).not.toHaveBeenCalled();
  });

  it('stores the consent before auth-service is asked', async () => {
    const t = build();
    const { revision } = t.disclosure.check({ topic: TOPIC, questions: [], focus: null });
    await t.service.start(
      startRequest({ topic: TOPIC, disclosureConsent: { revision, locale: 'en' } }),
    );
    expect(t.record).toHaveBeenCalledTimes(1);
    expect(t.record.mock.invocationCallOrder[0]).toBeLessThan(
      t.allowance.admit.mock.invocationCallOrder[0] as number,
    );
  });

  it('starts nothing when the consent cannot be saved', async () => {
    const t = build(vi.fn(async () => Promise.reject(new Error('db down'))));
    const { revision } = t.disclosure.check({ topic: TOPIC, questions: [], focus: null });
    await expect(
      t.service.start(
        startRequest({ topic: TOPIC, disclosureConsent: { revision, locale: 'en' } }),
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(t.store.all()).toEqual([]);
    expect(t.allowance.admit).not.toHaveBeenCalled();
  });
});
