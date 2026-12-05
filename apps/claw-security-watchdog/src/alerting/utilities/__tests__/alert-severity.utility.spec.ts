import { describe, expect, it } from 'vitest';
import { classifyAlertSeverity, isQualifyingAction } from '../alert-severity.utility';

describe('isQualifyingAction', () => {
  it('accepts alert and auto-act', () => {
    expect(isQualifyingAction('alert')).toBe(true);
    expect(isQualifyingAction('auto-act')).toBe(true);
  });

  it('rejects none', () => {
    expect(isQualifyingAction('none')).toBe(false);
  });
});

describe('classifyAlertSeverity', () => {
  it('is always HIGH for auto-act, whatever the confidence', () => {
    expect(classifyAlertSeverity({ recommendedAction: 'auto-act', confidence: 0.01 })).toBe('high');
    expect(classifyAlertSeverity({ recommendedAction: 'auto-act', confidence: 0 })).toBe('high');
  });

  it('is HIGH for alert at or above the threshold', () => {
    expect(classifyAlertSeverity({ recommendedAction: 'alert', confidence: 0.75 })).toBe('high');
    expect(classifyAlertSeverity({ recommendedAction: 'alert', confidence: 0.99 })).toBe('high');
  });

  it('is LOW for alert below the threshold', () => {
    expect(classifyAlertSeverity({ recommendedAction: 'alert', confidence: 0.74 })).toBe('low');
    expect(classifyAlertSeverity({ recommendedAction: 'alert', confidence: 0 })).toBe('low');
  });
});
