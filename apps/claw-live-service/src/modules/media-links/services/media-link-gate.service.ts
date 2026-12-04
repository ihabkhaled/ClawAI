import { Injectable } from '@nestjs/common';
import { MediaLinkFailureCode } from '@claw/shared-types';

import { LivePolicyService } from '../../policy/services/live-policy.service';
import {
  MEDIA_LINK_DAILY_CAPS,
  MEDIA_LINK_STORED_BYTES_PER_DAY,
} from '../constants/media-link.constants';
import type { MediaLinkKind } from '../enums/media-link-kind.enum';
import { MediaLinkError } from '../errors/media-link.error';
import { MediaLinkQuotaRepository } from '../repositories/media-link-quota.repository';

/** The kill switch and the daily cap. What cannot be read refuses: never an open default. */
@Injectable()
export class MediaLinkGateService {
  constructor(
    private readonly policy: LivePolicyService,
    private readonly quota: MediaLinkQuotaRepository,
  ) {}

  /** `chatMediaLinksEnabled` in the active Live policy; absent means on. */
  async assertEnabled(): Promise<void> {
    const active = await this.policy.active().catch(() => null);
    if (active === null || active.config.chatMediaLinksEnabled === false) {
      throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
    }
  }

  async countOne(kind: MediaLinkKind, userId: string): Promise<void> {
    const total = await this.quota.count(kind, userId, this.today());
    // eslint-disable-next-line security/detect-object-injection -- an enum key of a constant
    this.assertWithin(total, MEDIA_LINK_DAILY_CAPS[kind]);
  }

  /** Before a downloaded file is stored. A refused file stays counted. */
  async countStoredBytes(userId: string, bytes: number): Promise<void> {
    const total = await this.quota.addStoredBytes(userId, this.today(), bytes);
    this.assertWithin(total, MEDIA_LINK_STORED_BYTES_PER_DAY);
  }

  private assertWithin(total: number | null, cap: number): void {
    if (total === null) throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
    if (total > cap) throw new MediaLinkError(MediaLinkFailureCode.LIMIT_REACHED);
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }
}
