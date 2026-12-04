import { setTimeout as delay } from 'node:timers/promises';

import { Injectable } from '@nestjs/common';
import { MediaLinkFailureCode } from '@claw/shared-types';

import { MEDIA_LINK_REPLICA_SLOTS, MEDIA_LINK_USER_SLOTS } from '../constants/media-link.constants';
import {
  MEDIA_LINK_SLOT_POLL_MS,
  MEDIA_LINK_SLOT_WAIT_MS,
} from '../constants/media-link-timing.constants';
import type { MediaLinkKind } from '../enums/media-link-kind.enum';
import { MediaLinkError } from '../errors/media-link.error';

/**
 * Bounds the tools running at once on this replica and for one user. One user over their own bound
 * is refused at once; a full replica is waited for briefly, then refused.
 */
@Injectable()
export class MediaLinkSlotsService {
  private readonly running = new Map<MediaLinkKind, number>();
  private readonly perUser = new Map<string, number>();

  async run<T>(kind: MediaLinkKind, userId: string, work: () => Promise<T>): Promise<T> {
    const user = `${kind}:${userId}`;
    const held = this.perUser.get(user) ?? 0;
    // eslint-disable-next-line security/detect-object-injection -- an enum key of a constant
    if (held >= MEDIA_LINK_USER_SLOTS[kind]) {
      throw new MediaLinkError(MediaLinkFailureCode.LIMIT_REACHED);
    }
    this.perUser.set(user, held + 1);
    try {
      await this.takeReplicaSlot(kind);
      try {
        return await work();
      } finally {
        this.running.set(kind, (this.running.get(kind) ?? 1) - 1);
      }
    } finally {
      const left = (this.perUser.get(user) ?? 1) - 1;
      if (left === 0) this.perUser.delete(user);
      else this.perUser.set(user, left);
    }
  }

  /** Taken in the same tick as the check that found it free: a burst cannot overshoot. */
  private async takeReplicaSlot(kind: MediaLinkKind): Promise<void> {
    const until = Date.now() + MEDIA_LINK_SLOT_WAIT_MS;
    // eslint-disable-next-line security/detect-object-injection -- an enum key of a constant
    while ((this.running.get(kind) ?? 0) >= MEDIA_LINK_REPLICA_SLOTS[kind]) {
      if (Date.now() >= until) throw new MediaLinkError(MediaLinkFailureCode.UNAVAILABLE);
      await delay(MEDIA_LINK_SLOT_POLL_MS);
    }
    this.running.set(kind, (this.running.get(kind) ?? 0) + 1);
  }
}
