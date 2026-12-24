import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpDelete, httpGet, httpPost } from '@common/utilities';
import type {
  ComposeOutcome,
  ComposePort,
  ComposeRequest,
  FileKeeperPort,
} from '../types/video-ports.types';

// invariant(wire): added to the longest honest render time so our timeout never fires before file-service answers.
const COMPOSE_TIMEOUT_MARGIN_MS = 30_000;
// invariant(wire): capabilities and stop are small calls.
const SMALL_CALL_TIMEOUT_MS = 10_000;
const COMPOSE_ROUTE = '/api/v1/internal/files/compose';
const STOPPED_REASON = 'stopped';

const capabilities = z.object({ enabled: z.boolean(), maxWaitMs: z.number().int().positive() });
const answer = z.object({
  result: z.union([
    z.object({
      ok: z.literal(true),
      outputs: z.array(z.object({ fileId: z.string(), sizeBytes: z.number() })).min(1),
    }),
    z.object({
      ok: z.literal(false),
      errorCode: z.string(),
      errorParams: z.record(z.string(), z.unknown()).optional(),
    }),
  ]),
});

/** The only caller of file-service's compose route (draw a video, join clips). Stop hangs up and says so. */
@Injectable()
export class FileComposeClient implements ComposePort, FileKeeperPort {
  private readonly logger = new Logger(FileComposeClient.name);

  async capabilities(): Promise<{ enabled: boolean; maxWaitMs: number }> {
    const body = await httpGet<unknown>(
      `${AppConfig.get().FILE_SERVICE_URL}${COMPOSE_ROUTE}/capabilities`,
      { timeout: SMALL_CALL_TIMEOUT_MS, headers: { Authorization: buildInterServiceAuthHeader() } },
    );
    return capabilities.parse(body);
  }

  async run(input: {
    userId: string;
    requestId: string;
    locale?: string;
    request: ComposeRequest;
    signal?: AbortSignal;
  }): Promise<ComposeOutcome> {
    const { maxWaitMs } = await this.capabilities();
    const body = {
      userId: input.userId,
      requestId: input.requestId,
      kind: input.request.kind,
      spec: input.request.spec,
      ...(input.locale === undefined ? {} : { locale: input.locale }),
    };
    const raw = await httpPost<unknown>(
      `${AppConfig.get().FILE_SERVICE_URL}${COMPOSE_ROUTE}`,
      body,
      {
        timeout: maxWaitMs + COMPOSE_TIMEOUT_MARGIN_MS,
        headers: { Authorization: buildInterServiceAuthHeader() },
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      },
    );
    const parsed = answer.safeParse(raw);
    if (!parsed.success) {
      this.logger.warn('compose answered in a shape we do not know');
      return { ok: false, errorCode: 'BAD_ANSWER', stopped: false };
    }
    const { result } = parsed.data;
    if (result.ok) {
      const [output] = result.outputs;
      return { ok: true, fileId: output?.fileId ?? '', bytes: output?.sizeBytes ?? 0 };
    }
    return {
      ok: false,
      errorCode: result.errorCode,
      stopped: result.errorParams?.['reason'] === STOPPED_REASON,
    };
  }

  async stop(userId: string, requestId: string): Promise<void> {
    try {
      await httpPost<unknown>(
        `${AppConfig.get().FILE_SERVICE_URL}${COMPOSE_ROUTE}/stop`,
        { userId, requestId },
        {
          timeout: SMALL_CALL_TIMEOUT_MS,
          headers: { Authorization: buildInterServiceAuthHeader() },
        },
      );
    } catch {
      this.logger.warn('compose stop did not reach file-service');
    }
  }

  async deleteFile(userId: string, fileId: string): Promise<boolean> {
    try {
      await httpDelete(
        `${AppConfig.get().FILE_SERVICE_URL}/api/v1/internal/files/${encodeURIComponent(fileId)}`,
        {
          params: { userId },
          headers: { Authorization: buildInterServiceAuthHeader() },
          timeout: SMALL_CALL_TIMEOUT_MS,
          validateStatus: (status) =>
            status < HttpStatus.AMBIGUOUS || status === HttpStatus.NOT_FOUND,
        },
      );
      return true;
    } catch {
      return false;
    }
  }
}
