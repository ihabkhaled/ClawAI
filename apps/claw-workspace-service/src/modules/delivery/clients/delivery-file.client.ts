import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { guardedFetch } from '../../../common/utilities/guarded-fetch.utility';
import { DELIVERY_CONTENT_OVERHEAD_BYTES } from '../constants/delivery.constants';
import { DeliveryErrorCode } from '../enums/delivery-error-code.enum';
import type { DeliveryFile, DeliveryFileInfo } from '../types/delivery.types';
import { deliveryError } from '../utilities/delivery-error.utility';
import { readDeliveryProvenance } from '../utilities/delivery-provenance.utility';
import { deliveryLimitMb } from '../utilities/delivery-text.utility';

const infoSchema = z.object({
  id: z.string(),
  userId: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  /** Past for a file that expired, or that the user deleted, and is not swept yet. */
  retentionExpiresAt: z.coerce.date().nullable(),
  provenance: z.unknown().optional(),
});

const contentSchema = z.object({
  filename: z.string(),
  mimeType: z.string(),
  content: z.string().nullable(),
});

/** Reads one of the user's own files from file-service. A foreign or expired id is "missing". */
@Injectable()
export class DeliveryFileClient {
  private readonly logger = new Logger(DeliveryFileClient.name);

  async describe(userId: string, fileId: string, timeoutMs: number): Promise<DeliveryFileInfo> {
    const body = await this.get(`metadata-internal/${encodeURIComponent(fileId)}`, timeoutMs);
    const info = infoSchema.safeParse(body);
    if (!info.success || info.data.userId !== userId) {
      throw this.missing();
    }
    const { retentionExpiresAt, provenance, ...file } = info.data;
    if (retentionExpiresAt !== null && retentionExpiresAt.getTime() <= Date.now()) {
      throw this.missing();
    }
    return { ...file, provenance: readDeliveryProvenance(provenance) };
  }

  /** `maxBytes` is checked against the described size first, so a large answer is never asked for. */
  async read(
    userId: string,
    info: DeliveryFileInfo,
    maxBytes: number,
    timeoutMs: number,
  ): Promise<DeliveryFile> {
    if (info.sizeBytes > maxBytes) {
      throw this.tooLarge(maxBytes);
    }
    const path = `${encodeURIComponent(info.id)}/content?userId=${encodeURIComponent(userId)}`;
    const body = await this.get(path, timeoutMs, maxBytes * 2 + DELIVERY_CONTENT_OVERHEAD_BYTES);
    const file = contentSchema.safeParse(body);
    if (!file.success || file.data.content === null) {
      throw this.missing();
    }
    const content = Buffer.from(file.data.content, 'base64');
    if (content.length === 0) {
      throw this.missing();
    }
    if (content.length > maxBytes) {
      throw this.tooLarge(maxBytes);
    }
    const { filename, mimeType } = file.data;
    return { filename, mimeType, content, provenance: info.provenance };
  }

  private async get(path: string, timeoutMs: number, maxResponseBytes?: number): Promise<unknown> {
    const config = AppConfig.get();
    let response: Response;
    try {
      response = await guardedFetch(
        config.FILE_SERVICE_URL,
        `${config.FILE_SERVICE_URL}/api/v1/internal/files/${path}`,
        {
          headers: { Authorization: `Service ${config.INTER_SERVICE_AUTH_TOKEN}` },
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
    } catch {
      throw this.failed();
    }
    if (response.status === Number(HttpStatus.NOT_FOUND)) {
      throw this.missing();
    }
    if (!response.ok) {
      this.logger.warn(`file-service read answered ${String(response.status)}`);
      throw this.failed();
    }
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (maxResponseBytes !== undefined && declared > maxResponseBytes) {
      await response.body?.cancel();
      throw this.failed();
    }
    return response.json().catch(() => null);
  }

  private missing(): Error {
    return deliveryError(DeliveryErrorCode.SOURCE_MISSING, HttpStatus.NOT_FOUND);
  }

  private failed(): Error {
    return deliveryError(DeliveryErrorCode.SEND_FAILED, HttpStatus.BAD_GATEWAY);
  }

  private tooLarge(limit: number): Error {
    return deliveryError(DeliveryErrorCode.LIMIT_EXCEEDED, HttpStatus.PAYLOAD_TOO_LARGE, {
      limit: deliveryLimitMb(limit),
    });
  }
}
