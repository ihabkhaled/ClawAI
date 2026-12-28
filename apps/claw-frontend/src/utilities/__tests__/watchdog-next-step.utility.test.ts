import { describe, expect, it } from 'vitest';

import { getWatchdogNextStepKey } from '@/utilities/watchdog-attack-outcome.utility';

describe('getWatchdogNextStepKey', () => {
  it('calls it our problem only when the kind proves success', () => {
    expect(getWatchdogNextStepKey('secret-leaked', 'served')).toBe(
      'adminWatchdog.attack.nextStep.systemProblem',
    );
  });

  it('says nothing needs a fix when the server returned no content', () => {
    expect(getWatchdogNextStepKey(null, 'not-found')).toBe(
      'adminWatchdog.attack.nextStep.failedAttempt',
    );
  });

  it('sends an answered request and a missing outcome to the log', () => {
    for (const outcome of ['served', null, undefined]) {
      expect(getWatchdogNextStepKey(null, outcome)).toBe('adminWatchdog.attack.nextStep.unproven');
    }
  });
});
