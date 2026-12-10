import { describe, expect, it } from 'vitest';
import { attackPipeline } from '../../notify/mongo-notify-store';
import { ONE_PER_REQUEST_STAGE } from '../../outcome/one-per-request';
import {
  buildAttackMatch,
  buildFamiliesPipeline,
  buildHourOfDayPipeline,
  buildNeedsAttentionPipeline,
  buildOutcomeTotalsPipeline,
  buildTopAttackersPipeline,
  SELF_TEST_FAILURE_FILTER,
} from '../dashboard-query';

const NOW = new Date('2026-12-10T12:30:00.000Z');

describe('dashboard pipelines', () => {
  it('counts only events with an outcome, never the self-probe', () => {
    expect(buildAttackMatch('24h', NOW)).toEqual({
      detectedAt: { $gte: '2026-12-09T13:00:00.000Z' },
      'rawEvidence.outcome': { $exists: true, $ne: null },
      'rawEvidence.kind': { $ne: 'self-probe' },
    });
  });

  it('counts HTTP requests only in the funnel and the attackers', () => {
    // SSH, database and MCP refusals carry an outcome but no request method.
    for (const pipeline of [
      buildOutcomeTotalsPipeline('24h', NOW),
      buildTopAttackersPipeline('24h', NOW),
    ]) {
      expect(pipeline[0]).toMatchObject({
        $match: { 'rawEvidence.evidence.method': { $type: 'string' } },
      });
    }
  });

  it('counts a request once, the same way the emailed totals do', () => {
    for (const pipeline of [
      buildOutcomeTotalsPipeline('24h', NOW),
      buildTopAttackersPipeline('24h', NOW),
      buildFamiliesPipeline('24h', NOW),
      buildHourOfDayPipeline('24h', NOW),
      attackPipeline(NOW, NOW),
    ]) {
      expect(pipeline[1]).toBe(ONE_PER_REQUEST_STAGE);
    }
  });

  it('matches the gap the self-test emits', () => {
    expect(SELF_TEST_FAILURE_FILTER).toEqual({
      'rawEvidence.kind': 'monitoring-gap',
      'rawEvidence.check': 'self-test',
    });
  });

  it('bounds every list and never uses $facet', () => {
    const pipelines = [
      buildTopAttackersPipeline('30d', NOW),
      buildFamiliesPipeline('30d', NOW),
      buildNeedsAttentionPipeline(),
    ];
    for (const pipeline of pipelines) {
      expect(pipeline.some((stage) => '$limit' in stage)).toBe(true);
      expect(pipeline.some((stage) => '$facet' in stage)).toBe(false);
    }
  });

  it('looks for served, server-error, unknown, tamper and monitoring gaps among open alerts', () => {
    const match = JSON.stringify(buildNeedsAttentionPipeline()[0]);
    for (const wanted of [
      '"acknowledged":{"$ne":true}',
      'outcomeCounts.served',
      'server-error',
      'unknown',
      'watchdog-self-protection',
      'monitoring-gap',
      'config-source-unavailable',
    ]) {
      expect(match).toContain(wanted);
    }
  });
});
