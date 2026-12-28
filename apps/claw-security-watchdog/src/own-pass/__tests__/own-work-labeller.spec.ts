import { describe, expect, it, vi } from 'vitest';
import type { StoredPass } from '../own-pass-store.types';
import { OwnPassActor, OwnPassScope } from '../own-pass.types';
import { createOwnWorkLabeller } from '../own-work-labeller';
import { event } from './own-pass-label.spec';

const stored: StoredPass = {
  nonce: 'abcdefghijklmnopqrst',
  actor: OwnPassActor.Claude,
  scopes: [OwnPassScope.Server],
  issuedAt: Date.UTC(2027, 0, 1, 10, 0, 0),
  expiresAt: Date.UTC(2027, 0, 1, 10, 30, 0),
  fromAddress: '198.51.100.7',
  acceptedAt: Date.UTC(2027, 0, 1, 10, 0, 0),
};

describe('createOwnWorkLabeller', () => {
  it('asks for the passes at the event time and names the actor', async () => {
    const activeAt = vi.fn(async () => [stored]);
    const subject = event();
    expect(await createOwnWorkLabeller({ activeAt })(subject)).toBe(OwnPassActor.Claude);
    expect(activeAt).toHaveBeenCalledWith(Date.parse(subject.detectedAt));
  });

  it('claims nothing when the store is unreadable', async () => {
    const activeAt = vi.fn(async () => {
      throw new Error('mongo down');
    });
    expect(await createOwnWorkLabeller({ activeAt })(event())).toBeNull();
  });

  it('claims nothing that ownWorkLabel refuses, and reads nothing for an unscoped domain', async () => {
    const activeAt = vi.fn(async () => [stored]);
    const label = createOwnWorkLabeller({ activeAt });
    expect(await label(event({ rawEvidence: { kind: 'attack-served' } }))).toBeNull();
    expect(await label(event({ source: '203.0.113.9' }))).toBeNull();
    activeAt.mockClear();
    expect(await label(event({ domain: 'cert' }))).toBeNull();
    expect(activeAt).not.toHaveBeenCalled();
  });
});
