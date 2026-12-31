import { ClawEffortProfile, TokenLedgerContext } from '@claw/shared-types';

import type { CreateMessageData } from '../../types/chat-messages.types';
import {
  currentTurnEffort,
  isEffortRejection,
  isFixedLowEffortCall,
  runWithTurnEffort,
  sentEffortOf,
  storedEffortOf,
  withResolvedEffort,
  withTurnEffortMetadata,
} from '../turn-effort.utility';

const target = { provider: 'GROK', model: 'grok-4.5' };
const answer = { threadId: 't', role: 'ASSISTANT', content: 'a', ...target } as CreateMessageData;

describe('turn effort', () => {
  it('takes the six pickable levels and treats anything else as not picked', () => {
    for (const value of ['AUTO', 'ULTRA', 'turbo', undefined]) {
      runWithTurnEffort(value, () => expect(currentTurnEffort()).toBeUndefined());
    }
    for (const value of ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH', 'MAX']) {
      runWithTurnEffort(value, () => expect(currentTurnEffort()).toBe(value));
    }
    expect(storedEffortOf({ effortProfile: 'MAX' })).toBe('MAX');
    expect(storedEffortOf(null)).toBeUndefined();
  });

  it('stores the picked level on the user turn and nothing by default', () => {
    const turn = { ...answer, role: 'USER' } as CreateMessageData;
    expect(withTurnEffortMetadata(turn)).toBe(turn);
    runWithTurnEffort('HIGH', () =>
      expect(withTurnEffortMetadata(turn).metadata).toEqual({ effortProfile: 'HIGH' }),
    );
  });

  it('sends a supported level and adds no notice', () => {
    runWithTurnEffort('HIGH', () => {
      const options = withResolvedEffort(
        target,
        ClawEffortProfile.HIGH,
        ['low', 'high'],
        undefined,
        false,
      );
      expect(options.effortProfile).toBe('HIGH');
      expect(withTurnEffortMetadata(answer)).toBe(answer);
    });
  });

  it('notes the nearest lower level on the answer', () => {
    runWithTurnEffort('MAX', () => {
      const options = withResolvedEffort(
        target,
        ClawEffortProfile.MAX,
        ['low', 'high'],
        undefined,
        false,
      );
      expect(options.effortProfile).toBe('HIGH');
      expect(options.effortSupportedValues).toEqual(['low', 'high']);
      expect(withTurnEffortMetadata(answer).metadata).toEqual({
        effortNotice: { requested: 'MAX', applied: 'HIGH' },
      });
    });
  });

  it('sends nothing to a model with no level and says so', () => {
    runWithTurnEffort('MEDIUM', () => {
      const options = withResolvedEffort(
        target,
        ClawEffortProfile.MEDIUM,
        [],
        {
          fastPathEnabled: false,
          applyShortResponseConstraint: false,
          effortProfile: ClawEffortProfile.MEDIUM,
        },
        false,
      );
      expect(options.effortProfile).toBeUndefined();
      expect(withTurnEffortMetadata(answer).metadata).toEqual({
        effortNotice: { requested: 'MEDIUM', applied: null },
      });
    });
  });

  it('says nothing about Instant when there is nothing to switch off', () => {
    for (const lane of [
      { provider: 'GROK', values: [] as string[] },
      { provider: 'OLLAMA', values: ['low', 'high'] },
    ]) {
      runWithTurnEffort('MINIMAL', () => {
        const options = withResolvedEffort(
          { provider: lane.provider, model: 'grok-4.5' },
          ClawEffortProfile.MINIMAL,
          lane.values,
          undefined,
          false,
        );
        expect(options.effortProfile).toBeUndefined();
        expect(sentEffortOf(lane.provider, 'grok-4.5')).toBeUndefined();
        expect(withTurnEffortMetadata(answer)).toBe(answer);
      });
    }
  });

  it('gives Instant the lowest level of a model that cannot switch thinking off', () => {
    runWithTurnEffort('MINIMAL', () => {
      const options = withResolvedEffort(
        target,
        ClawEffortProfile.MINIMAL,
        ['medium', 'high'],
        undefined,
        false,
      );
      expect(options.effortProfile).toBe('MEDIUM');
      expect(sentEffortOf('GROK', 'grok-4.5')).toEqual({ value: 'medium', byDefault: false });
      expect(withTurnEffortMetadata(answer).metadata).toEqual({
        effortNotice: { requested: 'MINIMAL', applied: 'MEDIUM' },
      });
    });
  });

  it('keeps graders and input readers at the default', () => {
    expect(isFixedLowEffortCall(TokenLedgerContext.JUDGE, undefined)).toBe(true);
    expect(isFixedLowEffortCall(TokenLedgerContext.CHAT, 'long-input-read')).toBe(true);
    expect(isFixedLowEffortCall(TokenLedgerContext.IMAGE_GENERATION, 'vision-prompt')).toBe(true);
    expect(isFixedLowEffortCall(TokenLedgerContext.COMPARE, undefined)).toBe(false);
  });

  it('knows a refusal of the field from another refusal', () => {
    const refusal = (text: string, upstreamStatus: number): Error =>
      Object.assign(new Error(text), { upstreamStatus });
    expect(isEffortRejection(refusal('Unrecognized argument: reasoning_effort', 400))).toBe(true);
    expect(isEffortRejection(refusal('context too long', 400))).toBe(false);
    expect(isEffortRejection(refusal('reasoning service down', 503))).toBe(false);
  });
});
