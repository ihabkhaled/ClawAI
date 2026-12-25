import { type Channel, type ConsumeMessage } from 'amqplib';

export interface RabbitMQModuleOptions {
  url: string;
  exchangeName?: string;
  queuePrefix?: string;
  serviceName: string;
  /**
   * Maximum unacked messages a single consumer holds at once. Defaults to 50.
   *
   * Without this, RabbitMQ floods the consumer with every queued message and
   * the in-process Promise queue grows faster than the handler can drain —
   * heap exhaustion in seconds for high-volume consumers like
   * server-logs-service. Set higher for low-throughput consumers, lower
   * (e.g. 10) for very expensive handlers.
   */
  prefetchCount?: number;
}

export type MessageHandler = (data: unknown) => Promise<void>;

/** One queue and its handlers, in the order the service registered them. */
export type PendingSubscription = {
  pattern: string;
  handlers: MessageHandler[];
};

/** One consumed message with the channel and queue it came from. Internal: not exported by the index. */
export type Delivery = {
  msg: ConsumeMessage;
  channel: Channel;
  queueName: string;
  pattern: string;
  /** Positions of the handlers that already succeeded for this message. */
  done: number[];
};

export const RABBITMQ_MODULE_OPTIONS = 'RABBITMQ_MODULE_OPTIONS';
