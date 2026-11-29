import { Injectable } from '@nestjs/common';
import { type HighlightYoutubeAvailability } from '@claw/shared-types';

import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import type { HighlightAvailabilityQuery } from '../../contracts/types/highlight-publication.types';
import { HighlightPublicationAutoService } from './highlight-publication-auto.service';
import { HighlightPublicationStopService } from './highlight-publication-stop.service';
import { HighlightYoutubeAccountService } from './highlight-youtube-account.service';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';

/** PublicationPort, as the other Highlight packages see publishing. */
@Injectable()
export class HighlightPublicationPortService implements PublicationPort {
  constructor(
    private readonly gate: HighlightYoutubeGateService,
    private readonly auto: HighlightPublicationAutoService,
    private readonly stops: HighlightPublicationStopService,
    private readonly accounts: HighlightYoutubeAccountService,
  ) {}

  availability(query: HighlightAvailabilityQuery): Promise<HighlightYoutubeAvailability> {
    return this.gate.availability(query);
  }

  enqueueForJob(jobId: string): Promise<number> {
    return this.auto.enqueue(jobId);
  }

  cancelForJob(jobId: string): Promise<void> {
    return this.stops.stop({ jobId });
  }

  cancelForClip(clipId: string): Promise<void> {
    return this.stops.stop({ clipId });
  }

  purgeUser(userId: string): Promise<void> {
    return this.accounts.purgeUser(userId);
  }
}
