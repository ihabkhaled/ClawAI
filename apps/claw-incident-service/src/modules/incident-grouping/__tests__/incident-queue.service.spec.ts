import { INCIDENT_EVENTS_STORED_PATTERN } from '../../incidents/constants/incident-queue.constants';
import { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import { IncidentEventsStoredConsumer } from '../consumers/incident-events-stored.consumer';
import { IncidentQueueService } from '../services/incident-queue.service';
import { eventId } from './support/in-memory-grouping-prisma.helper';

describe('IncidentQueueService', () => {
  it('sends ids only, in messages of at most fifty', async () => {
    const rabbit = { publishConfirmed: vi.fn().mockResolvedValue(undefined) };
    const metrics = { increment: vi.fn() };
    const ids = Array.from({ length: 120 }, (_, index) => eventId(index));

    await new IncidentQueueService(rabbit as never, metrics).announceStored(ids);

    expect(rabbit.publishConfirmed.mock.calls.map((call) => call[0])).toEqual([
      INCIDENT_EVENTS_STORED_PATTERN,
      INCIDENT_EVENTS_STORED_PATTERN,
      INCIDENT_EVENTS_STORED_PATTERN,
    ]);
    expect(rabbit.publishConfirmed.mock.calls[2]?.[1]).toEqual({ eventIds: ids.slice(100) });
    expect(metrics.increment).not.toHaveBeenCalled();
  });

  it('sends nothing for nothing', async () => {
    const rabbit = { publishConfirmed: vi.fn() };
    await new IncidentQueueService(rabbit as never, { increment: vi.fn() }).announceStored([]);
    expect(rabbit.publishConfirmed).not.toHaveBeenCalled();
  });

  it('counts a broker outage and never throws: the rows wait for the sweeper', async () => {
    const rabbit = { publishConfirmed: vi.fn().mockRejectedValue(new Error('broker down')) };
    const metrics = { increment: vi.fn() };
    await expect(
      new IncidentQueueService(rabbit as never, metrics).announceStored([eventId(1)]),
    ).resolves.toBeUndefined();
    expect(metrics.increment).toHaveBeenCalledWith(IncidentMetric.QUEUE_PUBLISH_FAILED);
  });
});

describe('IncidentEventsStoredConsumer', () => {
  it('hands the message to the grouping service', async () => {
    const rabbit = { subscribe: vi.fn() };
    const grouping = { handle: vi.fn().mockResolvedValue(1) };
    await new IncidentEventsStoredConsumer(rabbit as never, grouping as never).onModuleInit();

    expect(rabbit.subscribe).toHaveBeenCalledWith(
      INCIDENT_EVENTS_STORED_PATTERN,
      expect.any(Function),
    );
    const callback = rabbit.subscribe.mock.calls[0]?.[1] as (message: unknown) => Promise<void>;
    await callback({ eventIds: [eventId(1)] });
    expect(grouping.handle).toHaveBeenCalledWith({ eventIds: [eventId(1)] });
  });

  it('rethrows a fixed text, so the broker retries and no payload reaches a log', async () => {
    const rabbit = { subscribe: vi.fn() };
    const grouping = { handle: vi.fn().mockRejectedValue(new Error('private text')) };
    await new IncidentEventsStoredConsumer(rabbit as never, grouping as never).onModuleInit();
    const callback = rabbit.subscribe.mock.calls[0]?.[1] as (message: unknown) => Promise<void>;
    await expect(callback({})).rejects.toThrow(/^Incident grouping failed$/u);
  });
});
