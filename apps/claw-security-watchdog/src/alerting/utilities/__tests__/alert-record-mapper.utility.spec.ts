import { describe, expect, it } from 'vitest';
import {
  extractIsLikelyRealThreat,
  toAlertRecordInput,
  toAlertSummary,
  toEventAlertInput,
} from '../alert-record-mapper.utility';
import type {
  WatchdogAlertRecordDocument,
  WatchdogFindingDocument,
} from '../../types/alerting.types';

describe('toAlertRecordInput', () => {
  const baseFinding: WatchdogFindingDocument = {
    id: 'finding-1',
    domain: 'log',
    source: '203.0.113.7',
    recommendedAction: 'alert',
    confidence: 0.9,
    summary: 'Repeated auth failures.',
    detectedAt: new Date('2026-12-01T00:00:00.000Z'),
    evidence: { isLikelyRealThreat: true },
  };

  it('returns null for recommendedAction: none — alerting never reacts to it', () => {
    expect(toAlertRecordInput({ ...baseFinding, recommendedAction: 'none' })).toBeNull();
  });

  it('maps a qualifying finding, carrying summary over as explanation', () => {
    const input = toAlertRecordInput(baseFinding);
    expect(input).not.toBeNull();
    expect(input?.explanation).toBe('Repeated auth failures.');
    expect(input?.findingId).toBe('finding-1');
    expect(input?.severity).toBe('high');
  });

  it('classifies a low-confidence alert as low severity', () => {
    const input = toAlertRecordInput({ ...baseFinding, confidence: 0.1 });
    expect(input?.severity).toBe('low');
  });
});

describe('extractIsLikelyRealThreat', () => {
  it('reads the boolean out of evidence when present', () => {
    expect(extractIsLikelyRealThreat({ isLikelyRealThreat: true })).toBe(true);
    expect(extractIsLikelyRealThreat({ isLikelyRealThreat: false })).toBe(false);
  });

  it('degrades to null for a missing or malformed evidence shape, never throwing', () => {
    expect(extractIsLikelyRealThreat(undefined)).toBeNull();
    expect(extractIsLikelyRealThreat(null)).toBeNull();
    expect(extractIsLikelyRealThreat('a string')).toBeNull();
    expect(extractIsLikelyRealThreat({ isLikelyRealThreat: 'yes' })).toBeNull();
  });
});

describe('toAlertSummary', () => {
  it('projects every field of a stored document', () => {
    const document: WatchdogAlertRecordDocument = {
      _id: 'alert-1',
      findingId: 'finding-1',
      recommendedAction: 'alert',
      severity: 'high',
      explanation: 'Explanation text.',
      confidence: 0.9,
      isLikelyRealThreat: true,
      domain: 'log',
      source: '203.0.113.7',
      detectedAt: new Date('2026-12-01T00:00:00.000Z'),
      status: 'emailed',
      emailSentAt: new Date('2026-12-01T00:01:00.000Z'),
      digestBatchId: null,
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    };

    expect(toAlertSummary(document)).toEqual({
      id: 'alert-1',
      findingId: 'finding-1',
      recommendedAction: 'alert',
      severity: 'high',
      explanation: 'Explanation text.',
      confidence: 0.9,
      isLikelyRealThreat: true,
      domain: 'log',
      source: '203.0.113.7',
      detectedAt: document.detectedAt,
      status: 'emailed',
      emailSentAt: document.emailSentAt,
      digestBatchId: null,
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      createdAt: document.createdAt,
    });
  });
});

describe('toEventAlertInput kind', () => {
  const event = {
    id: 'e1',
    domain: 'log' as const,
    severity: 'suspicious' as const,
    source: '203.0.113.7',
    detectedAt: '2026-12-01T00:00:00.000Z',
    summary: 's',
  };

  it('keeps the detector kind for the verdict, and none when the event has none', () => {
    expect(toEventAlertInput({ ...event, rawEvidence: { kind: 'attack-signature' } })?.kind).toBe(
      'attack-signature',
    );
    expect(toEventAlertInput({ ...event, rawEvidence: {} })).not.toHaveProperty('kind');
  });
});
