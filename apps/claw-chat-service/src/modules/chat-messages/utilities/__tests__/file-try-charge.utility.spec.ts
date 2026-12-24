import { describe, expect, it } from 'vitest';
import { isFileTryChargeId } from '@claw/shared-entitlements';

import { chargeIdOf, fileTryCallId, writerCallId } from '../file-try-charge.utility';

const TURN = { userMessageId: '0b5d6f0e-1c7a-4d3e-9b2f-7a1c2d3e4f50', regenerateCounter: 2 };

describe('file try charge ids (ADR-319)', () => {
  it('names a call by its try, so one prefix finds every call of the try and no other', () => {
    const id = fileTryCallId(TURN, 'h', 'office-edit-plan', 'main', '0', '4096');

    expect(id).toBe(`filetry:${TURN.userMessageId}:2:h.office-edit-plan.main.0.4096`);
    expect(isFileTryChargeId(id)).toBe(true);
  });

  it('makes a tag with a colon safe, never a second try prefix', () => {
    expect(fileTryCallId(TURN, 'a:b')).toBe(`filetry:${TURN.userMessageId}:2:a.b`);
  });

  it('shortens a tag that is too long and keeps the id within what auth-service accepts', () => {
    const id = fileTryCallId({ ...TURN, regenerateCounter: 1_000_000 }, 'x'.repeat(500));

    expect(id.length).toBeLessThanOrEqual(128);
    expect(id.startsWith(`filetry:${TURN.userMessageId}:1000000:`)).toBe(true);
  });

  it('gives every call of the writer a name of its own', () => {
    expect(writerCallId(TURN, 0)).not.toBe(writerCallId(TURN, 0));
    expect(writerCallId(TURN, 0).length).toBeLessThanOrEqual(128);
  });

  it('sends a charge id to the quota only when the call is a call of a file try', () => {
    expect(chargeIdOf({ requestId: writerCallId(TURN, 0) })).toMatch(/^filetry:/u);
    expect(chargeIdOf({ requestId: 'file:abc:0:0' })).toBeUndefined();
    expect(chargeIdOf({})).toBeUndefined();
    expect(chargeIdOf(undefined)).toBeUndefined();
  });
});
