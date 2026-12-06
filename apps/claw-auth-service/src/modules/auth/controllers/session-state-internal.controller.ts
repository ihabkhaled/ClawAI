import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { SessionRevocationCacheService } from '../services/session-revocation-cache.service';
import { type SessionState } from '../types/session-state.types';

// Internal read for services that verify the access token themselves but hold no Redis access (the
// security watchdog's admin routes). @Public for the JWT guard, then ServiceTokenGuard requires
// INTER_SERVICE_AUTH_TOKEN. nginx does not proxy /api/v1/internal/*. It answers 503 when the
// revocation cache cannot be read, so the caller refuses instead of admitting on a guess.
@Controller('internal/sessions')
@Public()
@UseGuards(ServiceTokenGuard)
export class SessionStateInternalController {
  constructor(private readonly revocations: SessionRevocationCacheService) {}

  @Get(':sessionId/state')
  getState(@Param('sessionId') sessionId: string): Promise<SessionState> {
    return this.revocations.readSessionState(sessionId);
  }
}
