import { randomUUID } from 'node:crypto';

import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException } from '../../../common/errors/business.exception';
import { FileDeliveryState } from '../../../generated/prisma';
import { DeliveryMailAdapter } from '../adapters/delivery-mail.adapter';
import { DeliveryDriveClient } from '../clients/delivery-drive.client';
import { DeliveryFileClient } from '../clients/delivery-file.client';
import {
  DELIVERY_MS_PER_SECOND,
  DELIVERY_SECONDS_PER_DAY,
  DELIVERY_SECONDS_PER_HOUR,
} from '../constants/delivery.constants';
import type { PrepareDeliveryDto } from '../dto/delivery.dto';
import { DeliveryChannel } from '../enums/delivery-channel.enum';
import { DeliveryErrorCode } from '../enums/delivery-error-code.enum';
import { DeliveryReceiptRepository } from '../repositories/delivery-receipt.repository';
import { DeliveryRepository } from '../repositories/delivery.repository';
import { DELIVERY_SETTINGS } from '../../tunable-settings/settings/delivery.settings';
import type {
  DeliveryActor,
  DeliveryFile,
  DeliveryFileInfo,
  DeliveryOutcome,
  DeliveryPreview,
  DeliveryReceiptView,
  DeliverySettingsReader,
  PendingDelivery,
} from '../types/delivery.types';
import { deliveryError } from '../utilities/delivery-error.utility';
import { isPlatformMedia } from '../utilities/delivery-provenance.utility';
import {
  deliveryLimitMb,
  platformNote,
  safeDeliveryFilename,
} from '../utilities/delivery-text.utility';
import { DeliveryAuditService } from './delivery-audit.service';
import { DeliveryDriveService } from './delivery-drive.service';
import { DeliveryScanService } from './delivery-scan.service';

/**
 * Sends a produced file to its own owner, in two steps: `prepare` says what would go where and
 * sends nothing; `confirm`, an explicit second request by the same user, sends it once.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    private readonly files: DeliveryFileClient,
    private readonly scan: DeliveryScanService,
    private readonly mail: DeliveryMailAdapter,
    private readonly drive: DeliveryDriveService,
    private readonly driveClient: DeliveryDriveClient,
    private readonly repository: DeliveryRepository,
    private readonly audit: DeliveryAuditService,
    @Inject(CachedSettingsReader) private readonly settings: DeliverySettingsReader,
    private readonly receipts: DeliveryReceiptRepository,
  ) {}

  async prepare(actor: DeliveryActor, dto: PrepareDeliveryDto): Promise<DeliveryPreview> {
    this.assertEnabled(dto.channel);
    const info = await this.describeAllowed(actor, dto.fileId);
    const limit = this.maxBytes(dto.channel);
    if (info.sizeBytes > limit) {
      throw deliveryError(DeliveryErrorCode.LIMIT_EXCEEDED, HttpStatus.PAYLOAD_TOO_LARGE, {
        limit: deliveryLimitMb(limit),
      });
    }
    const connector =
      dto.channel === DeliveryChannel.DRIVE
        ? await this.drive.findOwnConnector(actor.id, dto.connectorId ?? null)
        : null;
    const pending: PendingDelivery = {
      channel: dto.channel,
      fileId: dto.fileId,
      filename: safeDeliveryFilename(info.filename),
      sizeBytes: info.sizeBytes,
      origin: info.provenance.origin,
      language: dto.language,
      connectorId: connector?.id ?? null,
      connectorName: connector?.name ?? null,
      preparedAt: Date.now(),
      ...(dto.requestId === undefined ? {} : { requestId: dto.requestId }),
    };
    const destination = this.destination(actor, pending);
    const deliveryId = randomUUID();
    const ttlSeconds = this.settings.get(DELIVERY_SETTINGS.confirmTtlSeconds);
    await this.repository.savePending(actor.id, deliveryId, pending, ttlSeconds);
    return {
      deliveryId,
      requiresConfirmation: true,
      channel: pending.channel,
      filename: pending.filename,
      sizeBytes: pending.sizeBytes,
      destination,
      platformMedia: isPlatformMedia(info.provenance),
      expiresInSeconds: ttlSeconds,
    };
  }

  async confirm(actor: DeliveryActor, deliveryId: string): Promise<DeliveryOutcome> {
    const pending = await this.repository.takePending(actor.id, deliveryId);
    if (pending === null) {
      throw deliveryError(DeliveryErrorCode.CONFIRMATION_EXPIRED, HttpStatus.GONE);
    }
    const { requestId } = pending;
    const earlier =
      requestId === undefined ? null : await this.receipts.claim(actor.id, requestId, pending);
    if (earlier !== null) {
      if (earlier.state !== FileDeliveryState.SENT) {
        throw deliveryError(DeliveryErrorCode.UNCERTAIN, HttpStatus.GATEWAY_TIMEOUT);
      }
      return this.outcome(actor, pending, earlier.url);
    }
    try {
      this.assertEnabled(pending.channel);
      await this.assertWithinRate(actor.id);
      const url = await this.send(actor, pending);
      await this.close(actor.id, requestId, null, url);
      await this.audit.record(actor.id, pending, null);
      return this.outcome(actor, pending, url);
    } catch (error: unknown) {
      const code = error instanceof BusinessException ? error.code : DeliveryErrorCode.SEND_FAILED;
      await this.close(actor.id, requestId, code, null);
      await this.audit.record(actor.id, pending, code);
      throw error;
    }
  }

  /** What became of the send one chat message asked for. */
  async receipt(actor: DeliveryActor, requestId: string): Promise<DeliveryReceiptView> {
    const row = await this.receipts.find(actor.id, requestId);
    if (row === null) {
      return { state: null, destination: null, url: null };
    }
    const isEmail = row.channel === DeliveryChannel.EMAIL;
    return {
      state: row.state,
      destination: isEmail ? actor.email : row.connectorName,
      url: row.url,
    };
  }

  /** Best effort: a claim that cannot be closed stays, and an open claim never sends again by itself. */
  private async close(
    userId: string,
    requestId: string | undefined,
    errorCode: string | null,
    url: string | null,
  ): Promise<void> {
    if (requestId === undefined) return;
    try {
      if (errorCode === null) {
        await this.receipts.finish(userId, requestId, FileDeliveryState.SENT, url);
      } else if (errorCode === DeliveryErrorCode.UNCERTAIN) {
        await this.receipts.finish(userId, requestId, FileDeliveryState.UNCERTAIN);
      } else {
        await this.receipts.release(userId, requestId);
      }
    } catch {
      this.logger.warn('close: the receipt of a delivery could not be written');
    }
  }

  private outcome(
    actor: DeliveryActor,
    pending: PendingDelivery,
    url: string | null,
  ): DeliveryOutcome {
    const { channel, filename } = pending;
    return {
      delivered: true,
      channel,
      filename,
      destination: this.destination(actor, pending),
      url,
    };
  }

  async cancel(actor: DeliveryActor, deliveryId: string): Promise<void> {
    await this.repository.discardPending(actor.id, deliveryId);
  }

  private async send(actor: DeliveryActor, pending: PendingDelivery): Promise<string | null> {
    if (pending.channel === DeliveryChannel.EMAIL) {
      const file = await this.loadClean(actor, pending);
      await this.mail.send(this.ownAddress(actor), pending.language, file, this.timeoutMs());
      return null;
    }
    const connector = await this.drive.findOwnConnector(actor.id, pending.connectorId);
    const file = await this.loadClean(actor, pending);
    const token = await this.drive.accessToken(connector);
    const note = platformNote(pending.language, file.provenance);
    return this.driveClient.upload(token, file, note, this.timeoutMs());
  }

  /** One of the user's own files, unless it is platform media and the admin switched its delivery off. */
  private async describeAllowed(actor: DeliveryActor, fileId: string): Promise<DeliveryFileInfo> {
    const info = await this.files.describe(actor.id, fileId, this.timeoutMs());
    if (
      isPlatformMedia(info.provenance) &&
      !this.settings.get(DELIVERY_SETTINGS.platformMediaEnabled)
    ) {
      throw deliveryError(DeliveryErrorCode.CHANNEL_DISABLED, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return info;
  }

  private async loadClean(actor: DeliveryActor, pending: PendingDelivery): Promise<DeliveryFile> {
    const info = await this.describeAllowed(actor, pending.fileId);
    const stored = await this.files.read(
      actor.id,
      info,
      this.maxBytes(pending.channel),
      this.timeoutMs(),
    );
    const file = { ...stored, filename: safeDeliveryFilename(stored.filename) };
    await this.scan.assertClean(file);
    return file;
  }

  private destination(actor: DeliveryActor, pending: PendingDelivery): string {
    return pending.channel === DeliveryChannel.EMAIL
      ? this.ownAddress(actor)
      : (pending.connectorName ?? '');
  }

  private assertEnabled(channel: DeliveryChannel): void {
    const flag =
      channel === DeliveryChannel.EMAIL
        ? DELIVERY_SETTINGS.emailEnabled
        : DELIVERY_SETTINGS.driveEnabled;
    if (!this.settings.get(flag)) {
      throw deliveryError(DeliveryErrorCode.CHANNEL_DISABLED, HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (channel === DeliveryChannel.EMAIL) {
      this.mail.assertAvailable();
    }
  }

  private async assertWithinRate(userId: string): Promise<void> {
    const windows = [
      [DELIVERY_SECONDS_PER_HOUR, this.settings.get(DELIVERY_SETTINGS.maxPerHour)],
      [DELIVERY_SECONDS_PER_DAY, this.settings.get(DELIVERY_SETTINGS.maxPerDay)],
    ] as const;
    for (const [seconds, limit] of windows) {
      if ((await this.repository.countSend(userId, seconds)) > limit) {
        throw deliveryError(DeliveryErrorCode.RATE_LIMITED, HttpStatus.TOO_MANY_REQUESTS, {
          limit,
          windowSeconds: seconds,
        });
      }
    }
  }

  private ownAddress(actor: DeliveryActor): string {
    if (!/^[^\s,;<>"]+@[^\s,;<>"@]+$/.test(actor.email ?? '')) {
      throw deliveryError(DeliveryErrorCode.NO_EMAIL_ADDRESS, HttpStatus.CONFLICT);
    }
    return actor.email;
  }

  private maxBytes(channel: DeliveryChannel): number {
    return this.settings.get(
      channel === DeliveryChannel.EMAIL
        ? DELIVERY_SETTINGS.emailMaxBytes
        : DELIVERY_SETTINGS.driveMaxBytes,
    );
  }

  private timeoutMs(): number {
    return this.settings.get(DELIVERY_SETTINGS.timeoutSeconds) * DELIVERY_MS_PER_SECOND;
  }
}
