import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_EVENT_PORT } from '../contracts/constants/highlight-tokens.constants';
import {
  HIGHLIGHT_SSE_DEFAULT_TIMINGS,
  HIGHLIGHT_SSE_TIMINGS,
} from './constants/highlight-sse.constants';
import { HighlightStreamController } from './controllers/highlight-stream.controller';
import { HighlightSseManager } from './managers/highlight-sse.manager';
import { HighlightStreamJobRepository } from './repositories/highlight-stream-job.repository';
import { HighlightEventBusService } from './services/highlight-event-bus.service';

/**
 * The job event bus (EventPort) and the job SSE route `GET /highlights/jobs/:id/stream`
 * (architecture 2.7). It provides and exports HIGHLIGHT_EVENT_PORT; @Global, so no other module
 * imports it. The stream needs JobViewPort (the jobs module); without it the route answers 503.
 */
@Global()
@Module({
  controllers: [HighlightStreamController],
  providers: [
    { provide: HIGHLIGHT_SSE_TIMINGS, useValue: HIGHLIGHT_SSE_DEFAULT_TIMINGS },
    HighlightEventBusService,
    { provide: HIGHLIGHT_EVENT_PORT, useExisting: HighlightEventBusService },
    HighlightStreamJobRepository,
    HighlightSseManager,
  ],
  exports: [HIGHLIGHT_EVENT_PORT],
})
export class HighlightRealtimeModule {}
