import { describe, expect, it } from 'vitest';
import { TranscriptionUnusableReason } from '../../../../common/enums';
import { type TranscriptionCostGroup } from '../../types/transcription-cost-report.types';
import {
  buildTranscriptionCostReport,
  transcriptionCostWindowStart,
} from '../transcription-cost-report.utility';

const group = (patch: Partial<TranscriptionCostGroup> = {}): TranscriptionCostGroup => ({
  day: '2026-12-01',
  surface: 'TRANSCRIPTION',
  provider: 'GEMINI',
  model: 'flash-lite',
  reason: TranscriptionUnusableReason.EMPTY,
  estimated: false,
  calls: 1,
  costMicroUsd: 100n,
  unknownCostCalls: 0,
  audioSeconds: 6,
  ...patch,
});

const SINCE = new Date('2026-11-25T00:00:00.000Z');

describe('buildTranscriptionCostReport', () => {
  it('splits failed, cut-off, blocked and undelivered calls, with estimates counted across them', () => {
    const report = buildTranscriptionCostReport(
      [
        group({ reason: TranscriptionUnusableReason.TRUNCATED, calls: 2, costMicroUsd: 20n }),
        group({ reason: TranscriptionUnusableReason.BLOCKED, calls: 3, costMicroUsd: 30n }),
        group({ reason: TranscriptionUnusableReason.UNDELIVERED, calls: 4, costMicroUsd: 40n }),
        group({ reason: TranscriptionUnusableReason.EMPTY, calls: 5, costMicroUsd: 50n }),
        group({
          reason: TranscriptionUnusableReason.TIMEOUT,
          estimated: true,
          calls: 6,
          costMicroUsd: 600n,
          unknownCostCalls: 1,
        }),
      ],
      7,
      SINCE,
    );

    expect(report.totals).toEqual({
      calls: 20,
      costMicroUsd: 740,
      unknownCostCalls: 1,
      audioSeconds: 30,
      cutOffCalls: 2,
      blockedCalls: 3,
      undeliveredCalls: 4,
      failedCalls: 11,
      estimatedCalls: 6,
      estimatedCostMicroUsd: 600,
    });
    // The four outcomes are a partition of the calls.
    const { cutOffCalls, blockedCalls, undeliveredCalls, failedCalls, calls } = report.totals;
    expect(cutOffCalls + blockedCalls + undeliveredCalls + failedCalls).toBe(calls);
  });

  it('totals by day (newest first), provider, model and source (dearest first)', () => {
    const report = buildTranscriptionCostReport(
      [
        group({ day: '2026-11-30', costMicroUsd: 5n }),
        group({ day: '2026-12-01', provider: 'OPENAI', model: 'whisper-1', costMicroUsd: 900n }),
        group({ day: '2026-12-01', surface: 'HIGHLIGHT_STUDIO', costMicroUsd: 7n }),
        group({ day: '2026-12-01', model: 'flash', costMicroUsd: 1n }),
      ],
      7,
      SINCE,
    );

    expect(report).toMatchObject({ days: 7, since: SINCE.toISOString() });
    expect(report.byDay.map((row) => [row.day, row.calls, row.costMicroUsd])).toEqual([
      ['2026-12-01', 3, 908],
      ['2026-11-30', 1, 5],
    ]);
    expect(report.byProvider.map((row) => [row.provider, row.costMicroUsd])).toEqual([
      ['OPENAI', 900],
      ['GEMINI', 13],
    ]);
    expect(report.byModel.map((row) => [row.provider, row.model, row.costMicroUsd])).toEqual([
      ['OPENAI', 'whisper-1', 900],
      ['GEMINI', 'flash-lite', 12],
      ['GEMINI', 'flash', 1],
    ]);
    expect(report.bySource.map((row) => [row.source, row.calls])).toEqual([
      ['TRANSCRIPTION', 3],
      ['HIGHLIGHT_STUDIO', 1],
    ]);
  });

  it('is all zeros and empty lists with nothing recorded', () => {
    const report = buildTranscriptionCostReport([], 30, SINCE);

    expect(report.totals.calls).toBe(0);
    expect(report.totals.costMicroUsd).toBe(0);
    expect([report.byDay, report.byProvider, report.byModel, report.bySource]).toEqual([
      [],
      [],
      [],
      [],
    ]);
  });
});

describe('transcriptionCostWindowStart', () => {
  it('is the UTC midnight that makes today the last of the days asked for', () => {
    const now = new Date('2026-12-01T23:59:59.000Z');
    expect(transcriptionCostWindowStart(1, now).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(transcriptionCostWindowStart(7, now).toISOString()).toBe('2026-11-25T00:00:00.000Z');
  });
});
