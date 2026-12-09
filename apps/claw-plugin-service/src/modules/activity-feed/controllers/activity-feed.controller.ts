import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { ACTIVITY_FEED_CACHE_CONTROL } from '../constants/activity-feed.constants';
import { type ActivityFeedQuery, activityFeedQuerySchema } from '../dto/activity-feed.dto';
import { ActivityFeedService } from '../services/activity-feed.service';
import { type ActivityFeedView } from '../types/activity-feed.types';

/** Service-token only, not routed by nginx. Read by claw-security-watchdog; metadata only. */
@Controller('internal/plugins/activity-feed')
@Public()
@UseGuards(ServiceTokenGuard)
export class ActivityFeedController {
  constructor(private readonly service: ActivityFeedService) {}

  @Get()
  @Header('Cache-Control', ACTIVITY_FEED_CACHE_CONTROL)
  read(
    @Query(new ZodValidationPipe(activityFeedQuerySchema)) query: ActivityFeedQuery,
  ): Promise<ActivityFeedView> {
    return this.service.read(query);
  }
}
