import amqplib from 'amqplib';
import { Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { CapabilityEventBusService } from '../../../agent/services/capability-event-bus.service';
import type { CapabilityStreamEvent } from '../../../agent/types/capability-stream.types';
import { RecipeEventConsumerManager } from '../recipe-event-consumer.manager';

/**
 * The live stream and the recipe runner both listen to the terminal capability events, and one
 * service has one queue per event: both must see every one of them.
 */
describe('terminal capability events in agent-service', () => {
  const consumers = new Map<string, Array<(msg: unknown) => void>>();
  const channel = {
    assertExchange: vi.fn(),
    prefetch: vi.fn(),
    assertQueue: vi.fn(),
    bindQueue: vi.fn(),
    consume: vi.fn((queue: string, onMessage: (msg: unknown) => void) => {
      consumers.set(queue, [...(consumers.get(queue) ?? []), onMessage]);
      return Promise.resolve({ consumerTag: queue });
    }),
    ack: vi.fn(),
    close: vi.fn(),
  };

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(amqplib, 'connect').mockResolvedValue({
      createChannel: () => Promise.resolve(channel),
      createConfirmChannel: () => Promise.resolve(channel),
      on: vi.fn(),
      close: vi.fn(),
    } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [EventPattern.AGENT_CAPABILITY_EXECUTED, 'executed', 'EXECUTED'],
    [EventPattern.AGENT_CAPABILITY_FAILED, 'failed', 'FAILED'],
    [EventPattern.AGENT_CAPABILITY_DENIED, 'denied', 'DENIED'],
  ])('gives %s to the stream and to the recipe runner', async (pattern, type, status) => {
    consumers.clear();
    const broker = new RabbitMQService({ url: 'amqp://broker', serviceName: 'agent-service' });
    const runner = { onStepInvocationTerminated: vi.fn().mockResolvedValue(undefined) };
    const bus = new CapabilityEventBusService(broker);
    const streamed: CapabilityStreamEvent[] = [];
    bus.eventBus.subscribe((event) => streamed.push(event));
    await broker.onModuleInit();
    await bus.onModuleInit();
    await new RecipeEventConsumerManager(broker, runner as never).onModuleInit();
    broker.onApplicationBootstrap();

    const registered = consumers.get(`claw.agent-service.${pattern}`) ?? [];
    expect(registered).toHaveLength(1);
    registered[0]?.({
      content: Buffer.from(JSON.stringify({ data: { invocationId: 'i1', userId: 'u1' } })),
      properties: { headers: {} },
    });

    await vi.waitFor(() => expect(runner.onStepInvocationTerminated).toHaveBeenCalledTimes(1));
    expect(runner.onStepInvocationTerminated).toHaveBeenCalledWith('i1', status, null, null);
    expect(streamed).toEqual([expect.objectContaining({ type, invocationId: 'i1' })]);
  });
});
