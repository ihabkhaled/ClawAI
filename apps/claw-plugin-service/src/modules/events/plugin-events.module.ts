import { Module } from '@nestjs/common';

import { PluginEventsManager } from './managers/plugin-events.manager';

/** RabbitMQService comes from the global RabbitMQModule. */
@Module({
  providers: [PluginEventsManager],
  exports: [PluginEventsManager],
})
export class PluginEventsModule {}
