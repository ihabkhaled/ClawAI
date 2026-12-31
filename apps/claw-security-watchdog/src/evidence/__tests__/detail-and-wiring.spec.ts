import { describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import { AlertDispatcher } from '../../alerting/alert-dispatcher';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { FakeAlertMailer } from '../../alerting/__tests__/support/fake-alert-mailer';
import { FakeAlertStore } from '../../alerting/__tests__/support/fake-alert-store';
import { handleAlertDetail } from '../../explorer/search.routes';
import { FakeSendOutbox } from '../../notify/__tests__/support/fake-send-outbox';
import { readLogEvidence } from '../evidence-view';
import { FakeEvidenceStore } from './support';

const live = async () => ({ revoked: false, passwordChangeSatisfied: false });

describe('log evidence on the alert detail', () => {
  const detail = { id: 'alert-1' };
  const reader = { alertDetail: async () => detail as never };
  const call = async (read: Parameters<typeof handleAlertDetail>[5]) => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    const token = `Bearer ${signTestAccessToken({ role: UserRole.ADMIN, mustChangePassword: false })}`;
    return handleAlertDetail(token, 'alert-1', reader, live, undefined, read);
  };

  it('adds the field in the route only, so AI readers of the detail never see it', async () => {
    const store = new FakeEvidenceStore();
    const result = await call((id) => readLogEvidence(id, store));
    expect(result.body).toMatchObject({ logEvidence: { state: 'not-taken', rows: [] } });
    expect(detail).toEqual({ id: 'alert-1' });
  });

  it('still answers 200 when the evidence store fails', async () => {
    const store = new FakeEvidenceStore();
    store.find = async () => {
      throw new Error('down');
    };
    const result = await call((id) => readLogEvidence(id, store));
    expect(result).toMatchObject({
      statusCode: 200,
      body: { logEvidence: { state: 'unavailable', reason: 'store-error' } },
    });
  });
});

describe('dispatcher evidence hook', () => {
  const event = {
    id: 'event-1',
    domain: 'log' as const,
    severity: 'confirmed-threat' as const,
    source: '203.0.113.7',
    detectedAt: new Date().toISOString(),
    summary: 'probe',
    rawEvidence: {},
  };

  it.each([
    ['fails', () => Promise.reject(new Error('down'))],
    ['never answers', () => new Promise<void>(() => undefined)],
  ])('sends the message even when the requester %s', async (_name, behaviour) => {
    const mailer = new FakeAlertMailer();
    const requester = vi.fn(behaviour);
    const dispatcher = new AlertDispatcher(
      new FakeAlertStore(),
      mailer,
      async () => false,
      async () => null,
      new FakeSendOutbox(),
      { prepare: async () => undefined },
      async () => null,
      requester,
    );
    await dispatcher.handleEvent(event);
    expect(requester).toHaveBeenCalledTimes(1);
    expect(mailer.immediateSends).toHaveLength(1);
  });
});
