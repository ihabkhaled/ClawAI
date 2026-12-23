import { randomUUID } from 'node:crypto';

import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { guardedFetch } from '../../../common/utilities/guarded-fetch.utility';
import { DRIVE_UPLOAD_URL } from '../constants/delivery.constants';
import { DeliveryErrorCode } from '../enums/delivery-error-code.enum';
import type { DeliveryFile } from '../types/delivery.types';
import { deliveryError } from '../utilities/delivery-error.utility';

const createdSchema = z.object({ id: z.string().min(1), webViewLink: z.url().optional() });

/**
 * Binary-safe Drive upload (the adapter's `UPLOAD_DRIVE` action carries text only). Creates a new
 * private file in the user's own My Drive: no parent, no permission change, so nothing is shared.
 * The caller scans the bytes first. An upload whose answer never came may still have made the file,
 * so that is UNCERTAIN, not a failure the user should simply repeat.
 */
@Injectable()
export class DeliveryDriveClient {
  private readonly logger = new Logger(DeliveryDriveClient.name);

  /** `note` marks platform media: it becomes the description, and the origin stays with the Drive copy. */
  async upload(
    accessToken: string,
    file: DeliveryFile,
    note: string | null,
    timeoutMs: number,
  ): Promise<string | null> {
    const { origin, platform } = file.provenance;
    const marks =
      note === null
        ? {}
        : {
            description: note,
            appProperties: {
              clawaiOrigin: origin,
              ...(platform === undefined ? {} : { clawaiPlatform: platform }),
            },
          };
    const boundary = `claw-delivery-${randomUUID()}`;
    const head = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify({ name: file.filename, mimeType: file.mimeType, ...marks }),
      `--${boundary}`,
      `Content-Type: ${file.mimeType}`,
      '',
      '',
    ].join('\r\n');
    const body = Buffer.concat([
      Buffer.from(head, 'utf8'),
      file.content,
      Buffer.from(`\r\n--${boundary}--`, 'utf8'),
    ]);
    let timedOut = false;
    const response = await guardedFetch(DRIVE_UPLOAD_URL, DRIVE_UPLOAD_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error: unknown) => {
      timedOut = error instanceof Error && error.name === 'TimeoutError';
      return null;
    });
    const created =
      response?.ok === true
        ? createdSchema.safeParse(await response.json().catch(() => null))
        : null;
    if (created?.success !== true) {
      this.logger.warn(`Drive upload failed: status ${String(response?.status ?? 'none')}`);
      throw timedOut || response?.ok === true
        ? deliveryError(DeliveryErrorCode.UNCERTAIN, HttpStatus.GATEWAY_TIMEOUT)
        : deliveryError(DeliveryErrorCode.SEND_FAILED, HttpStatus.BAD_GATEWAY);
    }
    return created.data.webViewLink ?? null;
  }
}
