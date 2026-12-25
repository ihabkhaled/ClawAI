# @claw/shared-rabbitmq

The shared RabbitMQ client every service publishes and consumes through.

A failed message is copied to a durable delay queue and acked only after the broker confirms
the copy, so a pending retry survives a restart. A retried message no longer expires after 24 h,
and a crash between confirm and ack can deliver it twice: consumers must stay idempotent.
Changing a delay queue argument needs a new queue name.

Subscribing twice to one pattern in one service gives one queue and one consumer, and every
message runs both handlers. Deliveries wait until every module has started.

See [shared packages](../../docs/04-backend/shared-packages.md) and
[the event bus](../../docs/03-architecture/event-bus.md).
