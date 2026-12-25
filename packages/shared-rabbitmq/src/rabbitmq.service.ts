import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import amqplib from 'amqplib';
import { EXCHANGE_NAME, RABBITMQ_QUEUE_PREFIX } from '@claw/shared-constants';
import { type EventPattern } from '@claw/shared-types';
import { DeferDeliveryError } from './defer-delivery.error';
import {
  type Delivery,
  type MessageHandler,
  type PendingSubscription,
  RABBITMQ_MODULE_OPTIONS,
  type RabbitMQModuleOptions,
} from './rabbitmq.types';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5000;
const MESSAGE_TTL_MS = 86_400_000; // 24 hours
const DEFAULT_PREFETCH_COUNT = 50;

@Injectable()
export class RabbitMQService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private connection: amqplib.ChannelModel | null = null;
  private channel: amqplib.Channel | null = null;
  private confirmChannel: amqplib.ConfirmChannel | null = null;
  private readonly logger = new Logger(RabbitMQService.name);
  private readonly exchangeName: string;
  private readonly queuePrefix: string;
  private readonly pendingSubscriptions: PendingSubscription[] = [];
  private consumerTags: string[] = [];
  /** True once this process is shutting down: a failed handler then leaves its message unacked. */
  private closing = false;
  /** True once `stopConsuming` ran: nothing is subscribed again, not even after a reconnect. */
  private consumingStopped = false;
  private openDeliveries: () => void = () => {};
  /**
   * Resolves once every module has subscribed. A message that arrives earlier waits, unacked: run at
   * once, it would miss the handlers that a later module adds to the same pattern.
   */
  private readonly allSubscribed = new Promise<void>((resolve) => {
    this.openDeliveries = resolve;
  });

  constructor(
    @Inject(RABBITMQ_MODULE_OPTIONS)
    private readonly options: RabbitMQModuleOptions,
  ) {
    this.exchangeName = options.exchangeName ?? EXCHANGE_NAME;
    this.queuePrefix = options.queuePrefix ?? RABBITMQ_QUEUE_PREFIX;
  }

  async onModuleInit(): Promise<void> {
    await this.connect();
  }

  onApplicationBootstrap(): void {
    this.openDeliveries();
  }

  async onModuleDestroy(): Promise<void> {
    await this.disconnect();
  }

  private async connect(): Promise<void> {
    try {
      this.connection = await amqplib.connect(this.options.url);
      this.channel = await this.connection.createChannel();
      this.confirmChannel = await this.connection.createConfirmChannel();
      await this.channel.assertExchange(this.exchangeName, 'topic', { durable: true });
      await this.confirmChannel.assertExchange(this.exchangeName, 'topic', { durable: true });
      // Cap unacked-in-flight messages per consumer. Without this RabbitMQ delivers
      // the entire queue at once and high-volume consumers (server-logs ingesting
      // log.server from 16 services) blow their heap before MongoDB drains.
      const prefetchCount = this.options.prefetchCount ?? DEFAULT_PREFETCH_COUNT;
      await this.channel.prefetch(prefetchCount);
      this.logger.log(
        `Connected to RabbitMQ, exchange: ${this.exchangeName}, prefetch: ${String(prefetchCount)}`,
      );

      await this.replayPendingSubscriptions();

      this.connection.on('error', (err: Error) => {
        this.logger.error('RabbitMQ connection error', err);
      });

      this.connection.on('close', () => {
        if (this.closing) {
          return;
        }
        this.logger.warn('RabbitMQ connection closed, attempting reconnect...');
        this.channel = null;
        this.confirmChannel = null;
        setTimeout(() => {
          void this.connect();
        }, 5000);
      });
    } catch (err) {
      this.logger.error('Failed to connect to RabbitMQ', err);
      setTimeout(() => {
        void this.connect();
      }, 5000);
    }
  }

  /**
   * Stops taking new deliveries; the ones already handed to a handler stay open until they are acked
   * or the channel closes (the broker then gives them to another consumer). From here a handler that
   * throws leaves its message unacked instead of retrying it from a timer. A service that must finish
   * or hand back its running work on SIGTERM calls this first, then closes with the module.
   */
  async stopConsuming(): Promise<void> {
    this.consumingStopped = true;
    this.closing = true;
    const tags = this.consumerTags;
    this.consumerTags = [];
    for (const tag of tags) {
      try {
        await this.channel?.cancel(tag);
      } catch (err) {
        this.logger.warn(
          `Could not stop consumer ${tag}: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
    }
    this.logger.log(`Stopped consuming (${String(tags.length)} consumer(s))`);
  }

  private async disconnect(): Promise<void> {
    this.closing = true;
    try {
      if (this.channel) {
        await this.channel.close();
        this.channel = null;
      }
      if (this.confirmChannel) {
        await this.confirmChannel.close();
        this.confirmChannel = null;
      }
      if (this.connection) {
        await this.connection.close();
        this.connection = null;
      }
    } catch (err) {
      this.logger.error('Error disconnecting from RabbitMQ', err);
    }
  }

  async publish(pattern: EventPattern | string, payload: unknown): Promise<void> {
    if (!this.channel) {
      this.logger.error('Cannot publish: channel not available');
      return;
    }

    const message = Buffer.from(
      JSON.stringify({
        pattern,
        data: payload,
        timestamp: new Date().toISOString(),
        source: this.options.serviceName,
      }),
    );

    this.channel.publish(this.exchangeName, pattern, message, {
      persistent: true,
      contentType: 'application/json',
      expiration: String(MESSAGE_TTL_MS),
    });

    this.logger.debug(`Published event: ${pattern}`);
  }

  async publishConfirmed(pattern: EventPattern | string, payload: unknown): Promise<void> {
    if (!this.confirmChannel) {
      throw new Error('RabbitMQ confirmed publisher is unavailable');
    }

    const message = Buffer.from(
      JSON.stringify({
        pattern,
        data: payload,
        timestamp: new Date().toISOString(),
        source: this.options.serviceName,
      }),
    );

    const accepted = this.confirmChannel.publish(this.exchangeName, pattern, message, {
      persistent: true,
      contentType: 'application/json',
      expiration: String(MESSAGE_TTL_MS),
    });
    if (!accepted) {
      await new Promise<void>((resolve) => this.confirmChannel?.once('drain', resolve));
    }
    await this.confirmChannel.waitForConfirms();
    this.logger.debug(`Confirmed event: ${pattern}`);
  }

  /**
   * One queue and one consumer per pattern, however many handlers this service registers for it: each
   * message runs all of them. A second consumer on the queue would share the messages out instead.
   */
  async subscribe(pattern: EventPattern | string, handler: MessageHandler): Promise<void> {
    const existing = this.pendingSubscriptions.find((s) => s.pattern === pattern);
    if (existing) {
      existing.handlers.push(handler);
      return;
    }
    const subscription: PendingSubscription = { pattern, handlers: [handler] };
    this.pendingSubscriptions.push(subscription);

    if (!this.channel) {
      this.logger.warn(
        `Channel not available, subscription to ${pattern} will be established on connect`,
      );
      return;
    }

    await this.subscribeInternal(subscription);
  }

  private getRetryCount(msg: amqplib.ConsumeMessage): number {
    const headers = msg.properties.headers as Record<string, unknown> | undefined;
    return typeof headers?.['x-retry-count'] === 'number' ? headers['x-retry-count'] : 0;
  }

  private getDoneHandlers(msg: amqplib.ConsumeMessage): number[] {
    const headers = msg.properties.headers as Record<string, unknown> | undefined;
    const done = headers?.['x-done-handlers'];
    return Array.isArray(done) ? done.filter((i): i is number => typeof i === 'number') : [];
  }

  /**
   * Runs every handler of the pattern that has not succeeded on an earlier attempt and records the
   * ones that succeed now, so one handler's retry does not repeat another's work. A real failure
   * wins over a hand-back, so it stays counted and ends in the dead-letter queue.
   */
  private async runHandlers(
    { msg, done }: Delivery,
    handlers: readonly MessageHandler[],
  ): Promise<void> {
    const content = JSON.parse(msg.content.toString()) as Record<string, unknown>;
    const data = content['data'] ?? content;
    const results = await Promise.allSettled(
      handlers.map(async (handler, index) => {
        if (done.includes(index)) {
          return;
        }
        await handler(data);
        done.push(index);
      }),
    );
    const failures = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    if (failures.length > 0) {
      throw failures.find((f) => !(f instanceof DeferDeliveryError)) ?? failures[0];
    }
  }

  private async replayPendingSubscriptions(): Promise<void> {
    if (this.pendingSubscriptions.length === 0 || this.consumingStopped) {
      return;
    }

    this.logger.log(
      `Replaying ${String(this.pendingSubscriptions.length)} pending subscription(s)...`,
    );

    for (const sub of this.pendingSubscriptions) {
      await this.subscribeInternal(sub);
    }
  }

  private async subscribeInternal({ pattern, handlers }: PendingSubscription): Promise<void> {
    // Delivery tags belong to this channel: acking them on a later one would close that one.
    const channel = this.channel;
    if (!channel || this.consumingStopped) {
      return;
    }

    const queueName = `${this.queuePrefix}.${this.options.serviceName}.${pattern}`;
    const dlqName = `${queueName}.dlq`;

    await channel.assertQueue(dlqName, {
      durable: true,
      arguments: { 'x-message-ttl': MESSAGE_TTL_MS },
    });

    await channel.assertQueue(queueName, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': dlqName,
      },
    });
    await channel.bindQueue(queueName, this.exchangeName, pattern);

    const consumer = await channel.consume(queueName, (msg) => {
      if (!msg) {
        return;
      }
      const done = this.getDoneHandlers(msg);
      void this.handleConsumedMessage({ msg, channel, queueName, pattern, done }, handlers);
    });
    // A test double may answer nothing; a real broker always names the consumer.
    const consumerTag = (consumer as { consumerTag?: string } | undefined)?.consumerTag;
    if (consumerTag !== undefined) {
      this.consumerTags.push(consumerTag);
    }

    this.logger.log(`Subscribed to: ${pattern} on queue: ${queueName} (DLQ: ${dlqName})`);
  }

  private async handleConsumedMessage(
    delivery: Delivery,
    handlers: readonly MessageHandler[],
  ): Promise<void> {
    const { msg, channel, pattern } = delivery;
    const retryCount = this.getRetryCount(msg);

    await this.allSubscribed;
    // The connection dropped while this was held: the broker redelivers it, so running it would
    // run the message twice.
    if (this.channel !== channel) {
      return;
    }
    try {
      await this.runHandlers(delivery, handlers);
      channel.ack(msg);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unknown error';

      if (err instanceof DeferDeliveryError) {
        this.giveBack(delivery);
        return;
      }
      if (this.closing) {
        // The connection closes next and the broker hands the message to another consumer. Acking
        // here would lose it.
        this.logger.warn(`Left ${pattern} unacked while shutting down: ${errMsg}`);
        return;
      }

      if (retryCount < MAX_RETRIES) {
        this.logger.warn(
          `Retry ${String(retryCount + 1)}/${String(MAX_RETRIES)} for ${pattern}: ${errMsg}`,
        );
        await this.retryLater(delivery, retryCount + 1);
      } else {
        this.logger.error(
          `Message exhausted ${String(MAX_RETRIES)} retries on ${pattern}, sending to DLQ: ${errMsg}`,
        );
        this.deadLetter(delivery);
      }
    }
  }

  /**
   * Acks the message only after the broker confirmed its copy in a delay queue, so a crash at any
   * point leaves one of the two on the broker. While the copy cannot be stored the original stays
   * unacked; after the same number of tries and the same delays as a retry it is dead-lettered.
   */
  private async retryLater(delivery: Delivery, attempt: number): Promise<void> {
    const { msg, channel, pattern } = delivery;
    let publishTry = 1;
    // A shutdown or a replaced channel ends this: the broker redelivers the unacked message.
    while (!this.closing && this.channel === channel) {
      try {
        await this.publishToDelayQueue(delivery, attempt);
        this.settle(pattern, () => channel.ack(msg));
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'unknown error';
        if (publishTry > MAX_RETRIES) {
          this.logger.error(`Could not store the retry of ${pattern}, sending to DLQ: ${errMsg}`);
          this.deadLetter(delivery);
          return;
        }
        this.logger.warn(`Could not store the retry of ${pattern}, trying again: ${errMsg}`);
        const waitMs = RETRY_DELAY_MS * publishTry;
        await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
        publishTry += 1;
      }
    }
  }

  /**
   * One delay queue per subscription and delay: RabbitMQ expires only the head of a queue, so mixed
   * delays would hold each other up. When the TTL ends the broker moves the message back to this
   * subscription's queue only, not through the exchange to every service bound to the pattern. The
   * delay is part of the name, so a changed delay declares a new queue instead of clashing with the
   * arguments of an existing one.
   */
  private async publishToDelayQueue(
    { msg, queueName, done }: Delivery,
    attempt: number,
  ): Promise<void> {
    const confirmChannel = this.confirmChannel;
    if (!confirmChannel) {
      throw new Error('RabbitMQ confirmed publisher is unavailable');
    }

    const delayMs = RETRY_DELAY_MS * attempt;
    const delayQueue = `${queueName}.retry.${String(delayMs)}ms`;
    // Declared before every use: a publish to a queue that is gone is confirmed and then dropped.
    await confirmChannel.assertQueue(delayQueue, {
      durable: true,
      arguments: {
        'x-message-ttl': delayMs,
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': queueName,
      },
    });
    await new Promise<void>((resolve, reject) => {
      confirmChannel.sendToQueue(
        delayQueue,
        msg.content,
        {
          persistent: true,
          contentType: 'application/json',
          headers: {
            'x-retry-count': attempt,
            ...(done.length > 0 ? { 'x-done-handlers': done } : {}),
          },
        },
        (err: unknown) => {
          if (err) {
            reject(err instanceof Error ? err : new Error('broker refused the message'));
            return;
          }
          resolve();
        },
      );
    });
  }

  /** Returns one message to its queue untouched, as if it had never been delivered. */
  private giveBack({ msg, channel, pattern }: Delivery): void {
    this.settle(pattern, () => channel.nack(msg, false, true));
  }

  private deadLetter({ msg, channel, pattern }: Delivery): void {
    this.settle(pattern, () => channel.nack(msg, false, false));
  }

  private settle(pattern: string, answer: () => void): void {
    try {
      answer();
    } catch (err) {
      // A closed channel gives every unacked message back by itself.
      this.logger.warn(
        `Could not settle ${pattern}: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
    }
  }
}
