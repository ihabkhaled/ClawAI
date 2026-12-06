import { Module } from '@nestjs/common';

import { ActivityFeedController } from './controllers/activity-feed.controller';
import { ActivityFeedRepository } from './repositories/activity-feed.repository';
import { ActivityFeedService } from './services/activity-feed.service';

/** The read-only MCP activity feed for claw-security-watchdog. */
@Module({
  controllers: [ActivityFeedController],
  providers: [ActivityFeedService, ActivityFeedRepository],
})
export class ActivityFeedModule {}
