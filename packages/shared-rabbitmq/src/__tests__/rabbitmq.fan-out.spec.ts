import { Logger } from '@nestjs/common';
import amqplib from 'amqplib';

import { DeferDeliveryError } from '../defer-delivery.error';
import { RabbitMQService } from '../rabbitmq.service';

vi.mock('amqplib', () => ({ default: { connect: vi.fn() } }));

function createChannel() {
  return {
    cancel: vi.fn().mockResolvedValue(undefined),
    assertExchange: vi.fn().mockResolvedValue(undefined),
    prefetch: vi.fn().mockResolvedValue(undefined),
    publish: vi.fn().mockReturnValue(true),
    sendToQueue: vi.fn(
      (_queue: string, _content: Buffer, _options: unknown, done: (err: unknown) => void) => {
        done(null);
        return true;
      },
    ),
    assertQueue: vi.fn().mockResolvedValue(undefined),
    bindQueue: vi.fn().mockResolvedValue(undefined),
    consume: vi.fn().mockResolvedValue({ consumerTag: 'ctag-1' }),
    ack: vi.fn(),
    nack: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    once: vi.fn(),
    waitForConfirms: vi.fn().mockResolvedValue(undefined),
  };
}

function createConnection(
  channel: ReturnType<typeof createChannel>,
  confirm: ReturnType<typeof createChannel>,
) {
  const listeners = new Map<string, (arg?: unknown) => void>();
  return {
    listeners,
    createChannel: vi.fn().mockResolvedValue(channel),
    createConfirmChannel: vi.fn().mockResolvedValue(confirm),
    on: vi.fn((event: string, listener: (arg?: unknown) => void) => {
      listeners.set(event, listener);
    }),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function consumedMessage(data: unknown, retryCount?: number) {
  return {
    content: Buffer.from(JSON.stringify({ pattern: 'thing.happened', data })),
    properties: { headers: retryCount === undefined ? {} : { 'x-retry-count': retryCount } },
  };
}

describe('RabbitMQService: two handlers for one pattern', () => {
  let channel: ReturnType<typeof createChannel>;
  let confirm: ReturnType<typeof createChannel>;
  let connection: ReturnType<typeof createConnection>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    channel = createChannel();
    confirm = createChannel();
    connection = createConnection(channel, confirm);
    vi.mocked(amqplib.connect).mockReset();
    vi.mocked(amqplib.connect).mockResolvedValue(connection as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function connectedService() {
    const service = new RabbitMQService({ url: 'amqp://broker', serviceName: 'chat' });
    await service.onModuleInit();
    service.onApplicationBootstrap();
    return service;
  }

  const boom = () => Promise.reject(new Error('boom'));

  async function fanOut(first: () => Promise<void>, second: () => Promise<void>) {
    const service = await connectedService();
    await service.subscribe('thing.happened', first);
    await service.subscribe('thing.happened', second);
    return { service, onMessage: channel.consume.mock.calls[0]?.[1] as (msg: unknown) => void };
  }

  function retryHeaders(): unknown {
    return (confirm.sendToQueue.mock.calls[0]?.[2] as { headers: unknown }).headers;
  }

  it('starts one consumer and gives every message to both', async () => {
    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);
    const { onMessage } = await fanOut(first, second);

    onMessage(consumedMessage({ id: 1 }));
    onMessage(consumedMessage({ id: 2 }));
    await vi.runAllTimersAsync();

    expect(channel.consume).toHaveBeenCalledTimes(1);
    expect(first.mock.calls).toEqual([[{ id: 1 }], [{ id: 2 }]]);
    expect(second.mock.calls).toEqual([[{ id: 1 }], [{ id: 2 }]]);
    expect(channel.ack).toHaveBeenCalledTimes(2);
  });

  it('keeps both handlers after a reconnect', async () => {
    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);
    await fanOut(first, second);

    connection.listeners.get('close')?.();
    await vi.advanceTimersByTimeAsync(5000);
    const onMessage = channel.consume.mock.calls.at(-1)?.[1] as (msg: unknown) => void;
    onMessage(consumedMessage({ id: 1 }));
    await vi.runAllTimersAsync();

    expect(channel.consume).toHaveBeenCalledTimes(2);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('records the handler that succeeded when the other one fails', async () => {
    const ok = vi.fn().mockResolvedValue(undefined);
    const { onMessage } = await fanOut(boom, ok);

    onMessage(consumedMessage({ id: 1 }));
    await vi.advanceTimersByTimeAsync(0);

    expect(ok).toHaveBeenCalledTimes(1);
    expect(retryHeaders()).toEqual({ 'x-retry-count': 1, 'x-done-handlers': [1] });
  });

  it('does not run a recorded handler again on the retry', async () => {
    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);
    const { onMessage } = await fanOut(first, second);
    const msg = consumedMessage({ id: 1 }, 1);
    Object.assign(msg.properties.headers ?? {}, { 'x-done-handlers': [1] });

    onMessage(msg);
    await vi.runAllTimersAsync();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(channel.ack).toHaveBeenCalledWith(msg);
  });

  it('counts a real failure even when the other handler hands the message back', async () => {
    const defer = () => Promise.reject(new DeferDeliveryError('stopping'));
    const { onMessage } = await fanOut(defer, boom);

    onMessage(consumedMessage({ id: 1 }));
    await vi.advanceTimersByTimeAsync(0);

    expect(channel.nack).not.toHaveBeenCalled();
    expect(retryHeaders()).toEqual({ 'x-retry-count': 1 });
  });

  it('holds a message back until the application has started', async () => {
    const service = new RabbitMQService({ url: 'amqp://broker', serviceName: 'chat' });
    await service.onModuleInit();
    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);
    await service.subscribe('thing.happened', first);
    const onMessage = channel.consume.mock.calls[0]?.[1] as (msg: unknown) => void;

    onMessage(consumedMessage({ id: 1 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(first).not.toHaveBeenCalled();
    expect(channel.ack).not.toHaveBeenCalled();

    await service.subscribe('thing.happened', second);
    service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(channel.ack).toHaveBeenCalledTimes(1);
  });

  it('drops a held message whose connection was lost, and runs its redelivery once', async () => {
    const replacement = createChannel();
    connection.createChannel.mockResolvedValueOnce(channel).mockResolvedValueOnce(replacement);
    const service = new RabbitMQService({ url: 'amqp://broker', serviceName: 'chat' });
    await service.onModuleInit();
    const handler = vi.fn().mockResolvedValue(undefined);
    await service.subscribe('thing.happened', handler);
    const held = channel.consume.mock.calls[0]?.[1] as (msg: unknown) => void;
    held(consumedMessage({ id: 1 }));

    connection.listeners.get('close')?.();
    await vi.advanceTimersByTimeAsync(5000);
    const redeliver = replacement.consume.mock.calls[0]?.[1] as (msg: unknown) => void;
    redeliver(consumedMessage({ id: 1 }));
    service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(channel.ack).not.toHaveBeenCalled();
    expect(replacement.ack).toHaveBeenCalledTimes(1);
  });
});
