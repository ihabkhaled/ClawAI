import { INCIDENT_OVERFLOW_FINGERPRINT } from '../../incidents/constants/incident-redis.constants';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import {
  IncidentEventType,
  IncidentOutcome,
  IncidentSeverity,
  IncidentTrustStatus,
} from '../../incidents/enums/incident-stored.enum';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import { createLoadedSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { INCIDENT_FEATURE_OVERFLOW } from '../constants/incident-grouping.constants';
import { IncidentGroupingRepository } from '../repositories/incident-grouping.repository';
import { IncidentGroupingService } from '../services/incident-grouping.service';
import { incidentFeatureKey } from '../utilities/incident-fingerprint.utility';
import {
  eventId,
  fakeEvent,
  type FakeEvent,
  InMemoryGroupingPrisma,
} from './support/in-memory-grouping-prisma.helper';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

async function build(events: FakeEvent[]) {
  const prisma = new InMemoryGroupingPrisma(events);
  const config = { isOn: vi.fn().mockResolvedValue(true) };
  const cardinality = { admit: vi.fn().mockResolvedValue(true) };
  const metrics = { increment: vi.fn() };
  const settings = await createLoadedSettingsReader();
  const replica = (): IncidentGroupingService =>
    new IncidentGroupingService(
      new IncidentGroupingRepository(prismaDouble(prisma)),
      cardinality as never,
      settings,
      config as never,
      metrics,
    );
  return { prisma, config, cardinality, metrics, replica, service: replica() };
}

const idsOf = (events: readonly FakeEvent[]): string[] => events.map((event) => event.eventId);

describe('IncidentGroupingService', () => {
  it('costs one incident row for a flood of the same event from many accounts', async () => {
    const events = Array.from({ length: 1000 }, (_, index) =>
      fakeEvent(index, {
        userId: `user-${String(index % 7)}`,
        sanitizedMessage: `line ${String(index)} did not match`,
      }),
    );
    const { prisma, service, metrics } = await build(events);

    for (let start = 0; start < events.length; start += 50) {
      await service.handle({ eventIds: idsOf(events.slice(start, start + 50)) });
    }

    expect(prisma.incidents).toHaveLength(1);
    expect(prisma.incidents[0]).toMatchObject({ count: 1000, affectedVersions: ['1.2.3'] });
    // One counter for the error, one for its feature.
    expect(prisma.counters.map(({ count }) => count)).toEqual([1000, 1000]);
    expect(metrics.increment).toHaveBeenCalledWith(IncidentMetric.EVENTS_GROUPED, 50);
    expect(JSON.stringify(prisma.incidents)).not.toContain('user-');
  });

  it('counts a message once when it is delivered again', async () => {
    const { prisma, service } = await build([fakeEvent(1), fakeEvent(2)]);
    const message = { eventIds: [eventId(1), eventId(2)] };

    await expect(service.handle(message)).resolves.toBe(2);
    await expect(service.handle(message)).resolves.toBe(0);

    expect(prisma.incidents[0]?.count).toBe(2);
    expect(prisma.counters[0]?.count).toBe(2);
  });

  it('counts a message once when two replicas handle it at the same moment', async () => {
    const { prisma, replica } = await build([fakeEvent(1), fakeEvent(2)]);
    const message = { eventIds: [eventId(1), eventId(2)] };

    const grouped = await Promise.all([replica().handle(message), replica().handle(message)]);

    expect(grouped[0] + grouped[1]).toBe(2);
    expect(prisma.incidents[0]?.count).toBe(2);
  });

  it('leaves nothing half done when a write fails, and the retry counts it exactly once', async () => {
    const { prisma, service } = await build([fakeEvent(1)]);
    prisma.failCounterWrites = 1;

    await expect(service.handle({ eventIds: [eventId(1)] })).rejects.toThrow();
    expect(prisma.incidents).toEqual([]);
    expect(prisma.events[0]?.groupedAt).toBeNull();

    await expect(service.handle({ eventIds: [eventId(1)] })).resolves.toBe(1);
    expect(prisma.incidents[0]?.count).toBe(1);
  });

  it('does not let one failing group hold back the others', async () => {
    const { prisma, service } = await build([fakeEvent(1), fakeEvent(2, { errorCode: 'OTHER' })]);
    prisma.failCounterWrites = 1;

    await expect(service.handle({ eventIds: [eventId(1), eventId(2)] })).rejects.toThrow();
    expect(prisma.incidents).toHaveLength(1);

    await service.handle({ eventIds: [eventId(1), eventId(2)] });
    expect(prisma.incidents.map(({ count }) => count)).toEqual([1, 1]);
  });

  it('splits by version and by day, and keeps first seen, last seen and the highest severity', async () => {
    const early = new Date('2026-12-22T23:00:00.000Z');
    const late = new Date('2026-12-23T01:00:00.000Z');
    const { prisma, service } = await build([
      fakeEvent(1, { receivedAt: late }),
      fakeEvent(2, { receivedAt: early }),
      fakeEvent(3, { extensionVersion: '2.0.0' }),
    ]);

    await service.handle({ eventIds: [eventId(1), eventId(2), eventId(3)] });

    expect(prisma.incidents).toHaveLength(2);
    expect(prisma.incidents[0]).toMatchObject({
      count: 2,
      firstSeenAt: early,
      lastSeenAt: late,
      severity: IncidentSeverity.MEDIUM,
    });
    // The error is counted per day whatever the version (twice on the late day); the feature per version and day.
    expect(prisma.counters.map(({ count }) => count)).toEqual([2, 1, 1, 1, 1]);
  });

  it('puts events past the daily cap in the one overflow group', async () => {
    const events = [1, 2, 3].map((index) =>
      fakeEvent(index, {
        errorCode: `E${String(index)}`,
        extensionVersion: `1.0.${String(index)}`,
      }),
    );
    const { prisma, service, cardinality } = await build(events);
    // Two questions per failure: its feature, then its error.
    cardinality.admit
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);

    await service.handle({ eventIds: idsOf(events) });

    expect(prisma.incidents).toHaveLength(2);
    expect(prisma.incidents[1]).toMatchObject({
      fingerprint: INCIDENT_OVERFLOW_FINGERPRINT,
      count: 2,
      affectedVersions: [],
    });
    expect(cardinality.admit).toHaveBeenCalledWith(
      'user-a',
      new Date('2026-12-23T00:00:00.000Z'),
      expect.any(String),
      200,
    );
  });

  it.each([
    ['an unreadable reply', null],
    ['a Redis outage', new Error('redis down')],
  ])('groups nothing on %s of the cap store', async (_name, answer) => {
    const { prisma, service, cardinality } = await build([fakeEvent(1)]);
    if (answer === null) cardinality.admit.mockResolvedValue(null);
    else cardinality.admit.mockRejectedValue(answer);

    await expect(service.handle({ eventIds: [eventId(1)] })).rejects.toThrow();
    expect(prisma.incidents).toEqual([]);
  });

  it('groups nothing while the switch is OFF, and refuses when it cannot be read', async () => {
    const { prisma, service, config } = await build([fakeEvent(1)]);
    config.isOn.mockResolvedValue(false);
    await expect(service.handle({ eventIds: [eventId(1)] })).resolves.toBe(0);
    expect(config.isOn).toHaveBeenCalledWith(IncidentConfigKey.GROUPING);

    config.isOn.mockRejectedValue(incidentException(IncidentErrorCode.UNAVAILABLE));
    await expect(service.handle({ eventIds: [eventId(1)] })).rejects.toThrow();
    expect(prisma.incidents).toEqual([]);
    expect(prisma.events[0]?.groupedAt).toBeNull();
  });

  it('adds the count of SUCCESS events, opens no incident, and shares the feature with failures', async () => {
    const success = { outcome: IncidentOutcome.SUCCESS, errorCode: null, toolName: null };
    const { prisma, service } = await build([
      fakeEvent(1, { ...success, attempt: 50 }),
      fakeEvent(2, { ...success, attempt: 7 }),
      fakeEvent(3),
    ]);
    const message = { eventIds: [eventId(1), eventId(2), eventId(3)] };

    await expect(service.handle(message)).resolves.toBe(3);
    await expect(service.handle(message)).resolves.toBe(0);

    expect(prisma.incidents).toHaveLength(1);
    expect(prisma.events.slice(0, 2).map(({ incidentId }) => incidentId)).toEqual([null, null]);
    const feature = incidentFeatureKey(IncidentEventType.TOOL_CALL, '1.2.3');
    expect(feature).toHaveLength(64);
    const rate = prisma.counters.filter(({ fingerprint }) => fingerprint === feature);
    expect(rate.map(({ outcome, count }) => [outcome, count])).toEqual([
      [IncidentOutcome.SUCCESS, 57],
      [IncidentOutcome.FAILURE, 1],
    ]);
  });

  it('counts three numbered tries as three failures, not six', async () => {
    const { prisma, service } = await build(
      [1, 2, 3].map((attempt) => fakeEvent(attempt, { attempt })),
    );
    await service.handle({ eventIds: [eventId(1), eventId(2), eventId(3)] });
    expect(prisma.incidents[0]?.count).toBe(3);
    expect(prisma.counters.map(({ count }) => count)).toEqual([3, 3]);
  });

  it('puts successes past the daily cap under one overflow feature', async () => {
    const { prisma, service, cardinality } = await build([
      fakeEvent(1, { outcome: IncidentOutcome.SUCCESS, attempt: 4 }),
    ]);
    cardinality.admit.mockResolvedValue(false);
    await service.handle({ eventIds: [eventId(1)] });
    expect(prisma.incidents).toEqual([]);
    expect(prisma.counters).toMatchObject([{ fingerprint: INCIDENT_FEATURE_OVERFLOW, count: 4 }]);
  });

  it('never groups a quarantined event or an id that no longer exists', async () => {
    const { prisma, service } = await build([
      fakeEvent(1, { trustStatus: IncidentTrustStatus.QUARANTINED }),
    ]);
    await expect(service.handle({ eventIds: [eventId(1), eventId(99)] })).resolves.toBe(0);
    expect(prisma.incidents).toEqual([]);
  });

  it.each([
    ['nothing', undefined],
    ['text', 'drop table incidents'],
    ['no ids', { eventIds: [] }],
    ['an id that is not a uuid', { eventIds: ["1' OR '1'='1"] }],
    ['an extra field', { eventIds: [eventId(1)], severity: 'CRITICAL' }],
    ['too many ids', { eventIds: Array.from({ length: 51 }, (_, index) => eventId(index)) }],
  ])('refuses a poison message: %s', async (_name, message) => {
    const { service, config } = await build([fakeEvent(1)]);
    await expect(service.handle(message)).rejects.toThrow();
    expect(config.isOn).not.toHaveBeenCalled();
  });
});
