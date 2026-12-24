import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightTiktokPostStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_CLIP_STORE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import { HighlightTiktokHoldAdapter } from '../adapters/highlight-tiktok-hold.adapter';
import { HighlightTiktokClipFileRepository } from '../repositories/highlight-tiktok-clip-file.repository';
import { HighlightTiktokPostRepository } from '../repositories/highlight-tiktok-post.repository';
import type { HighlightTiktokPostRow } from '../types/highlight-tiktok.types';

/**
 * Deletes what is no longer needed: the held file of a finished post, and the posted rendition's
 * files once it is on TikTok. Whatever a crash left behind is picked up by the next run.
 */
@Injectable()
export class HighlightTiktokReleaseService {
  private readonly logger = new Logger(HighlightTiktokReleaseService.name);

  constructor(
    private readonly posts: HighlightTiktokPostRepository,
    private readonly clipFiles: HighlightTiktokClipFileRepository,
    private readonly holds: HighlightTiktokHoldAdapter,
    @Inject(HIGHLIGHT_CLIP_STORE_PORT) private readonly store: ClipStorePort,
  ) {}

  async releaseDue(now: Date): Promise<void> {
    for (const post of await this.posts.releasable(now)) {
      try {
        await this.release(post, now);
      } catch {
        this.logger.warn(`post ${post.id}: its files could not be deleted; trying again later`);
      }
    }
    await this.removeOrphans();
    await this.posts.blankWipedTitles();
  }

  /** A file whose post is gone (the job or the account's data was deleted) or already released. */
  private async removeOrphans(): Promise<void> {
    const held = await this.holds.heldIds();
    if (held.length === 0) return;
    const needed = await this.posts.unreleased(held);
    for (const id of held) {
      if (!needed.has(id)) await this.holds.release(id);
    }
  }

  private async release(post: HighlightTiktokPostRow, now: Date): Promise<void> {
    if (post.status === HighlightTiktokPostStatus.PUBLISHED) await this.deleteClipFiles(post, now);
    await this.holds.release(post.id);
    await this.posts.markReleased(post.id, now);
  }

  /**
   * Right after posting: the files of what TikTok held, unless another post or a YouTube upload of
   * that rendition still needs them. Other shapes and newer re-cuts are left alone.
   */
  private async deleteClipFiles(post: HighlightTiktokPostRow, now: Date): Promise<void> {
    const { clipId, renditionId, assetId } = post;
    if ((await this.posts.otherPendingOfRendition(renditionId, post.id)) > 0) return;
    if (await this.clipFiles.uploadNeeds(renditionId)) return;
    const files = await this.clipFiles.postedFiles(clipId, renditionId, assetId);
    if (files.length === 0) return;
    for (const file of files) await this.store.delete(file.relativePath);
    await this.clipFiles.markPosted(
      clipId,
      renditionId,
      files.map((file) => file.id),
      now,
    );
  }
}
