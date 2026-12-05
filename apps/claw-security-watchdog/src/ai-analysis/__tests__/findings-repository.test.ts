import { describe, expect, it } from 'vitest';
import type { WatchdogEvent } from '../../shared/event-bus';
import {
  InMemoryWatchdogFindingsRepository,
  toWatchdogFindingDocument,
} from '../findings-repository';
import type { AiAnalysisFinding } from '../types';

function makeFinding(overrides: Partial<AiAnalysisFinding> = {}): AiAnalysisFinding {
  const event: WatchdogEvent = {
    id: 'evt-9',
    domain: 'network',
    severity: 'suspicious',
    source: '203.0.113.9',
    detectedAt: '2026-12-05T02:00:00.000Z',
    summary: 'suspicious outbound connection',
    rawEvidence: { bytes: 4096 },
  };
  return {
    id: 'finding-9',
    event,
    verdict: {
      isLikelyRealThreat: true,
      confidence: 0.95,
      explanation: 'matches a known exfiltration pattern',
      recommendedAction: 'auto-act',
    },
    roleResults: [],
    analyzedAt: new Date('2026-12-05T02:00:05Z'),
    aiAnalysisFailed: false,
    ...overrides,
  };
}

describe('toWatchdogFindingDocument', () => {
  it('projects onto the exact shape auto-action/types.ts WatchdogFindingDocument expects', () => {
    const finding = makeFinding();
    const document = toWatchdogFindingDocument(finding);

    expect(document.id).toBe(finding.id);
    expect(document.domain).toBe(finding.event.domain);
    expect(document.source).toBe(finding.event.source);
    expect(document.recommendedAction).toBe('auto-act');
    expect(document.confidence).toBe(0.95);
    expect(document.summary).toBe(finding.verdict.explanation);
    expect(document.detectedAt).toEqual(new Date(finding.event.detectedAt));
    expect(document.proposedAction).toBeUndefined();
  });

  it('carries the raw evidence and failure flag through for audit, never dropping it', () => {
    const finding = makeFinding({ aiAnalysisFailed: true });
    const document = toWatchdogFindingDocument(finding);
    const evidence = document.evidence as Record<string, unknown>;

    expect(evidence.aiAnalysisFailed).toBe(true);
    expect(evidence.rawEvidence).toEqual({ bytes: 4096 });
  });
});

describe('InMemoryWatchdogFindingsRepository', () => {
  it('records every inserted finding in order', async () => {
    const repository = new InMemoryWatchdogFindingsRepository();
    const first = makeFinding({ id: 'a' });
    const second = makeFinding({ id: 'b' });

    await repository.insert(first);
    await repository.insert(second);

    expect(repository.findings.map((finding) => finding.id)).toEqual(['a', 'b']);
  });
});
