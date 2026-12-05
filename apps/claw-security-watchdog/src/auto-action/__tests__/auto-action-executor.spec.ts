import { describe, expect, it, vi } from 'vitest';
import { AutoActionExecutor } from '../auto-action-executor';
import { AutoActionType } from '../action-catalog';
import { InMemoryAutoActionBackend } from '../action-backend';
import {
  InMemoryAutoActionsRepository,
  InMemoryWatchdogEventsRepository,
} from '../watchdog-actions-repository';
import type { WatchdogEventRecord, WatchdogFindingDocument } from '../types';
import { ManualScheduler } from './support/manual-scheduler';

const NOW = new Date('2026-12-05T12:00:00.000Z');
const SOURCE_IP = '203.0.113.42';

function finding(overrides: Partial<WatchdogFindingDocument> = {}): WatchdogFindingDocument {
  return {
    id: 'finding-1',
    domain: 'ai-analysis',
    source: SOURCE_IP,
    recommendedAction: 'auto-act',
    confidence: 0.95,
    summary: 'Credential-stuffing pattern detected.',
    detectedAt: NOW,
    evidence: {},
    proposedAction: { type: AutoActionType.RateLimitSourceIp, target: SOURCE_IP },
    ...overrides,
  };
}

function event(overrides: Partial<WatchdogEventRecord> = {}): WatchdogEventRecord {
  return {
    id: 'evt-1',
    domain: 'log',
    severity: 'suspicious',
    source: SOURCE_IP,
    detectedAt: NOW,
    summary: 'auth-failure-burst',
    ...overrides,
  };
}

/** A finding + enough corroborating cross-domain events to clear the guard. */
function wellCorroboratedSetup() {
  const events = new InMemoryWatchdogEventsRepository([
    event({ id: 'evt-1', domain: 'log' }),
    event({ id: 'evt-2', domain: 'network' }),
  ]);
  return { events, theFinding: finding() };
}

function buildExecutor(opts: {
  backend?: InMemoryAutoActionBackend;
  actions?: InMemoryAutoActionsRepository;
  events?: InMemoryWatchdogEventsRepository;
  scheduler?: ManualScheduler;
  autoActionEnabledOverride?: boolean;
}) {
  const backend = opts.backend ?? new InMemoryAutoActionBackend();
  const actions = opts.actions ?? new InMemoryAutoActionsRepository();
  const events = opts.events ?? new InMemoryWatchdogEventsRepository();
  const scheduler = opts.scheduler ?? new ManualScheduler();
  const executor = new AutoActionExecutor({
    backend,
    actionsRepository: actions,
    eventsRepository: events,
    scheduler,
    now: () => NOW,
    autoActionEnabledOverride: opts.autoActionEnabledOverride,
  });
  return { executor, backend, actions, events, scheduler };
}

describe('AutoActionExecutor', () => {
  describe('whitelist enforcement', () => {
    it('rejects a finding with no proposedAction at all', async () => {
      const { events } = wellCorroboratedSetup();
      const { executor, backend, actions } = buildExecutor({
        events,
        autoActionEnabledOverride: true,
      });

      const record = await executor.process(finding({ proposedAction: undefined }));

      expect(record.status).toBe('rejected-not-whitelisted');
      expect(backend.calls).toEqual([]);
      expect(actions.records).toHaveLength(1);
      expect(record.justification).toMatch(/no proposedAction/);
    });

    it('rejects an action type outside the closed enum, however it is phrased', async () => {
      const { events } = wellCorroboratedSetup();
      const { executor, backend } = buildExecutor({ events, autoActionEnabledOverride: true });

      const record = await executor.process(
        finding({
          proposedAction: {
            // Not a real AutoActionType member — this is exactly the "generic
            // arbitrary remediation" shape the whitelist exists to block.
            type: 'shutdown-service' as AutoActionType,
            target: 'claw-chat-service',
          },
        }),
      );

      expect(record.status).toBe('rejected-not-whitelisted');
      expect(record.justification).toMatch(/not in the AutoActionType whitelist/);
      expect(backend.calls).toEqual([]);
    });

    it('rejects an implausible target even for a whitelisted type (e.g. injection-shaped IP)', async () => {
      const { events } = wellCorroboratedSetup();
      const { executor, backend } = buildExecutor({ events, autoActionEnabledOverride: true });

      const record = await executor.process(
        finding({
          proposedAction: { type: AutoActionType.RateLimitSourceIp, target: '1.2.3.4; rm -rf /' },
        }),
      );

      expect(record.status).toBe('rejected-not-whitelisted');
      expect(backend.calls).toEqual([]);
    });

    it('throws if called with a finding whose recommendedAction is not auto-act (caller bug)', async () => {
      const { executor } = buildExecutor({});
      await expect(executor.process(finding({ recommendedAction: 'alert' }))).rejects.toThrow(
        /recommendedAction/,
      );
    });
  });

  describe('confidence + correlation gating', () => {
    it('rejects a single high-confidence signal with no cross-domain corroboration', async () => {
      const events = new InMemoryWatchdogEventsRepository([event({ id: 'evt-1', domain: 'log' })]);
      const { executor, backend } = buildExecutor({ events, autoActionEnabledOverride: true });

      const record = await executor.process(finding({ confidence: 0.99 }));

      expect(record.status).toBe('rejected-guard-failed');
      expect(backend.calls).toEqual([]);
    });

    it('rejects a well-corroborated signal that is below the confidence floor', async () => {
      const { events } = wellCorroboratedSetup();
      const { executor, backend } = buildExecutor({ events, autoActionEnabledOverride: true });

      const record = await executor.process(finding({ confidence: 0.5 }));

      expect(record.status).toBe('rejected-guard-failed');
      expect(backend.calls).toEqual([]);
    });

    it('rejects when corroborating events belong to a different source (IP-framing attempt)', async () => {
      const events = new InMemoryWatchdogEventsRepository([
        event({ id: 'evt-1', domain: 'log', source: '198.51.100.9' }),
        event({ id: 'evt-2', domain: 'network', source: '198.51.100.9' }),
      ]);
      const { executor, backend } = buildExecutor({ events, autoActionEnabledOverride: true });

      const record = await executor.process(finding({ source: SOURCE_IP, confidence: 0.99 }));

      expect(record.status).toBe('rejected-guard-failed');
      expect(backend.calls).toEqual([]);
    });

    it('passes a high-confidence, cross-domain-corroborated finding', async () => {
      const { events } = wellCorroboratedSetup();
      const { executor, backend } = buildExecutor({ events, autoActionEnabledOverride: true });

      const record = await executor.process(finding());

      expect(record.status).toBe('executed');
      expect(backend.calls).toEqual([{ method: 'rateLimitSourceIp', sourceIp: SOURCE_IP }]);
    });
  });

  describe('dry-run-by-default behavior', () => {
    it('runs full decision logic but takes no real action when autoActionEnabled is false', async () => {
      const { events } = wellCorroboratedSetup();
      const { executor, backend, actions } = buildExecutor({
        events,
        autoActionEnabledOverride: false,
      });

      const record = await executor.process(finding());

      expect(record.status).toBe('dry-run');
      expect(record.dryRun).toBe(true);
      expect(backend.calls).toEqual([]); // no real call, even though the decision would have executed
      expect(actions.records).toHaveLength(1);
      expect(actions.records[0]?.justification).toMatch(/DRY RUN/);
    });

    it('still writes a rejected-not-whitelisted record (not "dry-run") when the action itself is invalid, even with auto-action enabled or disabled', async () => {
      const { events } = wellCorroboratedSetup();
      for (const autoActionEnabledOverride of [true, false]) {
        const { executor, backend, actions } = buildExecutor({ events, autoActionEnabledOverride });
        const record = await executor.process(finding({ proposedAction: undefined }));
        expect(record.status).toBe('rejected-not-whitelisted');
        expect(backend.calls).toEqual([]);
        expect(actions.records).toHaveLength(1);
      }
    });

    it('defaults to the real WATCHDOG_AUTO_ACTION_ENABLED flag (dry-run) when no override is given and the env var is unset', async () => {
      const original = process.env.WATCHDOG_AUTO_ACTION_ENABLED;
      delete process.env.WATCHDOG_AUTO_ACTION_ENABLED;
      vi.resetModules();
      try {
        const { AutoActionExecutor: FreshExecutor } = await import('../auto-action-executor');
        const { events } = wellCorroboratedSetup();
        const backend = new InMemoryAutoActionBackend();
        const actions = new InMemoryAutoActionsRepository();
        const executor = new FreshExecutor({
          backend,
          actionsRepository: actions,
          eventsRepository: events,
          scheduler: new ManualScheduler(),
          now: () => NOW,
          // no autoActionEnabledOverride: must fall through to the shared flag
        });

        const record = await executor.process(finding());

        expect(record.status).toBe('dry-run');
        expect(backend.calls).toEqual([]);
      } finally {
        if (original === undefined) delete process.env.WATCHDOG_AUTO_ACTION_ENABLED;
        else process.env.WATCHDOG_AUTO_ACTION_ENABLED = original;
        vi.resetModules();
      }
    });
  });

  describe('undo scheduling', () => {
    it('schedules an undo after a real rate-limit action and the undo removes it', async () => {
      const { events } = wellCorroboratedSetup();
      const scheduler = new ManualScheduler();
      const { executor, backend, actions } = buildExecutor({
        events,
        scheduler,
        autoActionEnabledOverride: true,
      });

      const record = await executor.process(finding());

      expect(record.status).toBe('executed');
      expect(backend.rateLimitedIps.has(SOURCE_IP)).toBe(true);
      expect(scheduler.tasks).toHaveLength(1);
      expect(scheduler.tasks[0]?.delayMs).toBe(record.undoAfterMs);
      expect(record.undoAfterMs).toBeGreaterThan(0);

      await scheduler.runAll();

      expect(backend.rateLimitedIps.has(SOURCE_IP)).toBe(false);
      expect(backend.calls).toEqual([
        { method: 'rateLimitSourceIp', sourceIp: SOURCE_IP },
        { method: 'removeSourceIpRateLimit', sourceIp: SOURCE_IP },
      ]);

      const undoRecord = actions.records.find((r) => r.status === 'undo-executed');
      expect(undoRecord).toBeDefined();
      expect(undoRecord?.actionId).toBe(record.actionId);
    });

    it('schedules and runs the disable/enable pair for an API-key action', async () => {
      const events = new InMemoryWatchdogEventsRepository([
        event({ id: 'evt-1', domain: 'log', source: 'key_abc123' }),
        event({ id: 'evt-2', domain: 'network', source: 'key_abc123' }),
      ]);
      const scheduler = new ManualScheduler();
      const { executor, backend } = buildExecutor({
        events,
        scheduler,
        autoActionEnabledOverride: true,
      });

      const record = await executor.process(
        finding({
          source: 'key_abc123',
          proposedAction: { type: AutoActionType.DisableApiKey, target: 'key_abc123' },
        }),
      );

      expect(record.status).toBe('executed');
      expect(backend.disabledApiKeys.has('key_abc123')).toBe(true);

      await scheduler.runAll();

      expect(backend.disabledApiKeys.has('key_abc123')).toBe(false);
    });

    it('never schedules an undo for a dry-run decision', async () => {
      const { events } = wellCorroboratedSetup();
      const scheduler = new ManualScheduler();
      const { executor } = buildExecutor({ events, scheduler, autoActionEnabledOverride: false });

      await executor.process(finding());

      expect(scheduler.tasks).toHaveLength(0);
    });

    it('never schedules an undo for a rejected (guard-failed) decision', async () => {
      const events = new InMemoryWatchdogEventsRepository([event({ id: 'evt-1', domain: 'log' })]);
      const scheduler = new ManualScheduler();
      const { executor } = buildExecutor({ events, scheduler, autoActionEnabledOverride: true });

      await executor.process(finding());

      expect(scheduler.tasks).toHaveLength(0);
    });

    it('records undo-failed (and does not throw) when the backend undo call rejects', async () => {
      const { events } = wellCorroboratedSetup();
      const scheduler = new ManualScheduler();
      const backend = new InMemoryAutoActionBackend();
      backend.removeSourceIpRateLimit = vi
        .fn()
        .mockRejectedValue(new Error('fail2ban-client unreachable'));
      const { executor, actions } = buildExecutor({
        events,
        scheduler,
        backend,
        autoActionEnabledOverride: true,
      });

      await executor.process(finding());
      await expect(scheduler.runAll()).resolves.toBeUndefined();

      const undoRecord = actions.records.find((r) => r.status === 'undo-failed');
      expect(undoRecord).toBeDefined();
      expect(undoRecord?.error).toMatch(/fail2ban-client unreachable/);
    });
  });

  describe('audit log completeness', () => {
    it('writes one audit record per processed finding, covering every decision path in a batch', async () => {
      const { events } = wellCorroboratedSetup();
      const scheduler = new ManualScheduler();
      const { executor, actions } = buildExecutor({
        events,
        scheduler,
        autoActionEnabledOverride: true,
      });

      const findings = [
        finding({ id: 'f-executed' }), // clears guard -> executed
        finding({ id: 'f-not-whitelisted', proposedAction: undefined }),
        finding({ id: 'f-guard-failed', confidence: 0.1 }),
      ];

      const records = await executor.processAll(findings);

      expect(records).toHaveLength(3);
      expect(actions.records).toHaveLength(3);
      expect(records.map((r) => r.status)).toEqual([
        'executed',
        'rejected-not-whitelisted',
        'rejected-guard-failed',
      ]);
    });

    it('every audit record carries finding id, confidence, chosen action, and a non-empty justification', async () => {
      const { events } = wellCorroboratedSetup();
      const { executor, actions } = buildExecutor({ events, autoActionEnabledOverride: true });

      await executor.process(finding());
      const record = actions.records[0];

      expect(record).toBeDefined();
      expect(record?.findingId).toBe('finding-1');
      expect(record?.confidence).toBe(0.95);
      expect(record?.actionType).toBe(AutoActionType.RateLimitSourceIp);
      expect(record?.target).toBe(SOURCE_IP);
      expect(record?.justification.length).toBeGreaterThan(0);
      expect(record?.correlatedDomains.sort()).toEqual(['log', 'network']);
      expect(record?.correlatedEventIds.sort()).toEqual(['evt-1', 'evt-2']);
      expect(record?.decidedAt).toEqual(NOW);
      expect(record?.id).toBeTruthy();
      expect(record?.actionId).toBeTruthy();
    });

    it('a finding that fails to execute is logged as execution-failed with the error, and schedules no undo', async () => {
      const { events } = wellCorroboratedSetup();
      const scheduler = new ManualScheduler();
      const backend = new InMemoryAutoActionBackend();
      backend.rateLimitSourceIp = vi.fn().mockRejectedValue(new Error('fail2ban-client timed out'));
      const { executor, actions } = buildExecutor({
        events,
        scheduler,
        backend,
        autoActionEnabledOverride: true,
      });

      const record = await executor.process(finding());

      expect(record.status).toBe('execution-failed');
      expect(record.error).toMatch(/fail2ban-client timed out/);
      expect(scheduler.tasks).toHaveLength(0);
      expect(actions.records).toHaveLength(1);
    });

    it('process() never throws for a well-formed finding, regardless of outcome', async () => {
      const events = new InMemoryWatchdogEventsRepository();
      const { executor } = buildExecutor({ events, autoActionEnabledOverride: true });
      await expect(executor.process(finding())).resolves.toBeDefined();
    });
  });
});
