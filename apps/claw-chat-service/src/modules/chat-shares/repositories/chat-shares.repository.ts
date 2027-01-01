import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type ChatShare,
  ChatShareAssetScanStatus,
  type ChatShareCreateInput,
  type ChatShareMessage,
  ChatShareMessageAsset,
  ChatShareSafetyStatus,
  ChatShareStatus,
  type ChatShareUpdateInput,
  ChatShareVisibility,
} from '../../../generated/prisma';
import { type PublishableSnapshotMessage } from '../types/chat-shares.types';
import type { PublicChatDiscoveryRow, SitemapCursor } from '../types/chat-share-discovery.types';

@Injectable()
export class ChatSharesRepository {
  private readonly logger = new Logger(ChatSharesRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findByThreadId(threadId: string): Promise<ChatShare | null> {
    this.logger.debug(`findByThreadId: ${threadId}`);
    return this.prisma.orm.public.ChatShare.where({ threadId }).first();
  }

  /**
   * Resolves a share for the PUBLIC endpoint.
   *
   * The status and visibility filters are in the WHERE clause, not applied to
   * the result afterwards. A revoked or private share is therefore
   * indistinguishable from one that never existed — the query simply returns
   * nothing, and a caller cannot learn that an identifier was once valid.
   */
  async findPublicByShareId(
    publicShareId: string,
  ): Promise<
    (ChatShare & { messages: (ChatShareMessage & { assets: ChatShareMessageAsset[] })[] }) | null
  > {
    this.logger.debug('findPublicByShareId');
    return this.prisma.orm.public.ChatShare.where({ publicShareId, status: ChatShareStatus.ACTIVE })
      .where((share) =>
        share.visibility.in([
          ChatShareVisibility.PUBLIC_UNLISTED,
          ChatShareVisibility.PUBLIC_INDEXED,
        ]),
      )
      .include('messages', (messages) =>
        messages
          .include('assets', (assets) => assets.orderBy((asset) => asset.sequence.asc()))
          .orderBy((message) => message.sequence.asc()),
      )
      .first();
  }

  /**
   * Replaces a share's published messages and bumps its version, atomically.
   *
   * Delete-then-insert inside ONE transaction is what makes a refresh safe: a
   * reader either sees the whole previous snapshot or the whole new one, never
   * a half-replaced transcript mixing two versions of the conversation.
   */
  async replaceSnapshot(
    shareId: string,
    messages: PublishableSnapshotMessage[],
    shareData: ChatShareUpdateInput,
  ): Promise<ChatShare> {
    this.logger.debug(`replaceSnapshot: share=${shareId} messages=${String(messages.length)}`);
    return this.prisma.transaction(async (tx) => {
      // Deleting the messages cascades to their assets, which is what makes a
      // refresh replace the whole snapshot rather than accumulate one.
      await tx.orm.public.ChatShareMessage.where({ chatShareId: shareId }).deleteAndCount();
      for (const message of messages) {
        // Created one at a time rather than with createMany, because each
        // message's assets need its generated id. A snapshot is capped at
        // MAX_SNAPSHOT_MESSAGES and this runs once per publish.
        const created = await tx.orm.public.ChatShareMessage.create({
          chatShareId: shareId,
          publicMessageId: message.publicMessageId,
          sequence: message.sequence,
          role: message.role,
          content: message.content,
          providerLabel: message.providerLabel,
          modelLabel: message.modelLabel,
          answerStopped: message.answerStopped,
          answerTruncated: message.answerTruncated,
          originalCreatedAt: message.originalCreatedAt,
        });
        if (message.assets.length > 0) {
          await tx.orm.public.ChatShareMessageAsset.createAndCount(
            message.assets.map((asset) => ({
              chatShareMessageId: created.id,
              publicAssetId: asset.publicAssetId,
              storedFileId: asset.storedFileId,
              mimeType: asset.mimeType,
              byteSize: asset.byteSize,
              altText: asset.altText,
              sequence: asset.sequence,
            })),
          );
        }
      }
      return tx.orm.public.ChatShare.where({ id: shareId })
        .updateFirst(shareData)
        .then((row) => requireRow(row, 'ChatShare'));
    });
  }

  /**
   * The file-service ids of every copy this share owns.
   *
   * Read before a snapshot is replaced or a share is revoked: the copies carry
   * no retention expiry, so nothing else will ever reclaim them.
   */
  async listStoredAssetFileIds(shareId: string): Promise<string[]> {
    const rows = await this.prisma.orm.public.ChatShareMessageAsset.where((asset) =>
      asset.message.some({ chatShareId: shareId }),
    )
      .select('storedFileId')
      .all();
    return rows.map((row) => row.storedFileId);
  }

  /**
   * Resolves one public asset, and only if its share is currently readable.
   *
   * The share status is part of the query rather than a check afterwards: that
   * is what makes a leaked asset URL die with the share, and what stops an asset
   * id from one share being read through another.
   */
  async findPublicAsset(
    publicShareId: string,
    publicAssetId: string,
  ): Promise<{ storedFileId: string; mimeType: string; ownerUserId: string } | null> {
    const asset = await this.prisma.orm.public.ChatShareMessageAsset.where({ publicAssetId })
      .where((row) =>
        row.message.some((message) =>
          message.share.some({ publicShareId, status: ChatShareStatus.ACTIVE }),
        ),
      )
      .select('storedFileId', 'mimeType')
      .include('message', (message) =>
        message.include('share', (share) => share.select('ownerUserId')),
      )
      .first();
    if (asset === null) return null;
    const { share } = withRelation(withRelation(asset, 'message').message, 'share');
    return {
      storedFileId: asset.storedFileId,
      mimeType: asset.mimeType,
      ownerUserId: share.ownerUserId,
    };
  }

  async create(data: ChatShareCreateInput): Promise<ChatShare> {
    this.logger.debug(`create: thread=${String(data.threadId)}`);
    return this.prisma.orm.public.ChatShare.create(data);
  }

  async update(id: string, data: ChatShareUpdateInput): Promise<ChatShare> {
    this.logger.debug(`update: ${id}`);
    return this.prisma.orm.public.ChatShare.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'ChatShare'));
  }

  async deleteById(id: string): Promise<void> {
    this.logger.debug(`deleteById: ${id}`);
    requireRow(await this.prisma.orm.public.ChatShare.where({ id }).deleteFirst(), 'ChatShare');
  }

  /**
   * The sitemap feed.
   *
   * Selects only the two fields a sitemap entry needs. Keyset-paginated on
   * updatedAt rather than OFFSET so the query stays flat as the table grows and
   * never loads every public share into memory.
   */
  async listIndexable(
    contentLocale: string,
    limit: number,
    cursor: SitemapCursor | null,
  ): Promise<PublicChatDiscoveryRow[]> {
    this.logger.debug(`listIndexable: limit=${String(limit)}`);
    return this.prisma.orm.public.ChatShare.where({
      status: ChatShareStatus.ACTIVE,
      visibility: ChatShareVisibility.PUBLIC_INDEXED,
      safetyStatus: ChatShareSafetyStatus.APPROVED,
      indexEligible: true,
      contentLocale,
    })
      .with((query) =>
        cursor === null
          ? query
          : query.where((share) =>
              or(
                share.updatedAt.lt(cursor.updatedAt),
                and(share.updatedAt.eq(cursor.updatedAt), share.id.lt(cursor.id)),
              ),
            ),
      )
      .select(
        'id',
        'ownerUserId',
        'publicShareId',
        'contentLocale',
        'title',
        'description',
        'publishedAt',
        'updatedAt',
      )
      .orderBy([(share) => share.updatedAt.desc(), (share) => share.id.desc()])
      .limit(limit)
      .all();
  }

  async countIndexable(contentLocale: string): Promise<number> {
    return this.prisma.orm.public.ChatShare.where({
      status: ChatShareStatus.ACTIVE,
      visibility: ChatShareVisibility.PUBLIC_INDEXED,
      safetyStatus: ChatShareSafetyStatus.APPROVED,
      indexEligible: true,
      contentLocale,
    })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * Revokes every share attached to a thread.
   *
   * Called when a thread is deleted. Revoking rather than deleting keeps the
   * identifier permanently spent, so it can never be reissued and resolve to
   * different content later.
   */
  async revokeForThread(threadId: string): Promise<number> {
    this.logger.debug(`revokeForThread: ${threadId}`);
    const result = await this.prisma.orm.public.ChatShare.where({
      threadId,
      status: ChatShareStatus.ACTIVE,
    }).updateAndCount({
      status: ChatShareStatus.REVOKED,
      visibility: ChatShareVisibility.PRIVATE,
      adsEligible: false,
      indexEligible: false,
      revokedAt: new Date(),
    });
    return result;
  }
  /** Every asset in a share still awaiting a moderation verdict. */
  async findPendingAssets(shareId: string): Promise<ChatShareMessageAsset[]> {
    return this.prisma.orm.public.ChatShareMessageAsset.where({
      scanStatus: ChatShareAssetScanStatus.PENDING,
    })
      .where((asset) => asset.message.some({ chatShareId: shareId }))
      .orderBy((asset) => asset.createdAt.asc())
      .all();
  }

  /**
   * Records one asset's moderation verdict.
   *
   * `scanReason` carries category names only. It is read by operators and must
   * never become a pointer back to the content it describes.
   */
  async recordAssetScan(
    assetId: string,
    status: ChatShareAssetScanStatus,
    reason: string | null,
  ): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ChatShareMessageAsset.where({ id: assetId }).updateFirst({
        scanStatus: status,
        scanReason: reason,
        scannedAt: new Date(),
      }),
      'ChatShareMessageAsset',
    );
  }

  /** True when the share has no asset left in a non-approved state. */
  async allAssetsApproved(shareId: string): Promise<boolean> {
    const outstanding = (
      await this.prisma.orm.public.ChatShareMessageAsset.where((asset) =>
        and(
          asset.message.some({ chatShareId: shareId }),
          asset.scanStatus.neq(ChatShareAssetScanStatus.APPROVED),
        ),
      ).aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return outstanding === 0;
  }

  /** Re-grants ad and index eligibility once every image has been cleared. */
  async setEligibility(
    shareId: string,
    adsEligible: boolean,
    indexEligible: boolean,
  ): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ChatShare.where({ id: shareId }).updateFirst({
        adsEligible,
        indexEligible,
      }),
      'ChatShare',
    );
  }
}
