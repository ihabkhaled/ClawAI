import amqplib from 'amqplib';
import { Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { WebhookEventConsumer } from '../../../suggestion-factory/consumers/webhook-event.consumer';
import { WebhookIngestConsumer } from '../webhook-ingest.consumer';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/**
 * The suggestion factory and the event ingest both listen to WORKSPACE_WEBHOOK_RECEIVED, and one
 * service has one queue per event: both must see every webhook.
 */
describe('webhook events in workspace-service', () => {
  const consumers: Array<(msg: unknown) => void> = [];
  const channel = {
    assertExchange: vi.fn(),
    prefetch: vi.fn(),
    assertQueue: vi.fn(),
    bindQueue: vi.fn(),
    consume: vi.fn((_queue: string, onMessage: (msg: unknown) => void) => {
      consumers.push(onMessage);
      return Promise.resolve({ consumerTag: 'c' });
    }),
    ack: vi.fn(),
    close: vi.fn(),
  };

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});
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

  it('gives every webhook to the suggestion factory and to the ingest', async () => {
    const broker = new RabbitMQService({ url: 'amqp://broker', serviceName: 'workspace-service' });
    const factory = { process: vi.fn().mockResolvedValue(undefined) };
    const prisma = {
      workspaceConnector: { findUnique: vi.fn().mockResolvedValue({ userId: 'u1' }) },
    };
    const mapper = { map: vi.fn().mockReturnValue(null) };
    await broker.onModuleInit();
    await new WebhookEventConsumer(broker, factory as never, prismaDouble(prisma)).onModuleInit();
    await new WebhookIngestConsumer(broker, mapper as never, {} as never).onModuleInit();
    broker.onApplicationBootstrap();

    expect(consumers).toHaveLength(1);
    consumers[0]?.({
      content: Buffer.from(
        JSON.stringify({
          pattern: EventPattern.WORKSPACE_WEBHOOK_RECEIVED,
          data: { connectorId: 'c1', provider: 'GITHUB', deliveryId: 'd1', body: {} },
        }),
      ),
      properties: { headers: {} },
    });

    await vi.waitFor(() => expect(channel.ack).toHaveBeenCalledTimes(1));
    expect(factory.process).toHaveBeenCalledTimes(1);
    expect(mapper.map).toHaveBeenCalledTimes(1);
  });
});
