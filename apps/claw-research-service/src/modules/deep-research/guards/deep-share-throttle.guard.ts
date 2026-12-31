import { Inject, Injectable, Optional } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import { CachedSettingsReader } from '@claw/shared-settings';

import { deepShareSettings } from '../../tunable-settings/settings/deep-share.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { DEEP_SHARE_THROTTLE_TTL_MS } from '../constants/deep-share-throttle.constants';
import { shareLinkTracker } from '../utilities/deep-share-tracker.utility';

/**
 * The public read is counted twice: for each address and for each link. Neither is a service-wide ceiling.
 * The keys are its own, so the global guard's count is not doubled.
 */
@Injectable()
export class DeepShareThrottleGuard extends ThrottlerGuard {
  @Optional()
  @Inject(CachedSettingsReader)
  private readonly reader?: CachedSettingsReader;

  protected override async handleRequest(request: ThrottlerRequest): Promise<boolean> {
    const perMinute = { ...request, ttl: DEEP_SHARE_THROTTLE_TTL_MS, blockDuration: 0 };
    await super.handleRequest({
      ...perMinute,
      limit: readResearchSetting(this.reader, deepShareSettings.shareReadsPerAddress),
      generateKey: (_context, tracker) => `deep-share-address:${tracker}`,
    });
    return super.handleRequest({
      ...perMinute,
      limit: readResearchSetting(this.reader, deepShareSettings.shareReadsPerLink),
      getTracker: shareLinkTracker,
      generateKey: (_context, tracker) => `deep-share-link:${tracker}`,
    });
  }
}
