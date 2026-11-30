import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { z } from 'zod';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HIGHLIGHT_GATEWAY_RETRY_DELAYS_MS } from '../../gateway/constants/highlight-gateway.constants';
import { HighlightGatewayRefusal } from '../../gateway/enums/highlight-gateway-refusal.enum';
import { highlightGatewayErrorSchema } from '../../gateway/schemas/highlight-gateway-reply.schema';
import { HighlightGatewayUnavailableError } from '../errors/highlight-gateway-unavailable.error';
import type {
  HighlightGatewayAnswer,
  HighlightGatewayCallOptions,
} from '../types/highlight-worker.types';
import { highlightGatewayFailure } from '../utilities/highlight-gateway-failure.utility';
import { HighlightGatewayTransportClient } from './highlight-gateway-transport.client';

/**
 * A typed gateway call. A 200 must match the reply schema; anything else becomes the error the
 * engine already understands: a lost lease, a HighlightError with its code, or
 * HighlightGatewayUnavailableError when whether it happened is unknown.
 */
@Injectable()
export class HighlightGatewayClient {
  private readonly logger = new Logger(HighlightGatewayClient.name);

  constructor(private readonly transport: HighlightGatewayTransportClient) {}

  async call<TReply>(
    path: string,
    body: unknown,
    schema: z.ZodType<TReply>,
    options: HighlightGatewayCallOptions,
  ): Promise<TReply> {
    const answer = await this.transport.post(path, body, options);
    if (answer.status === HttpStatus.OK.valueOf()) {
      const parsed = schema.safeParse(answer.body);
      if (parsed.success) return parsed.data;
      this.logger.warn(`gateway ${path} answered an unknown shape`);
      throw new HighlightGatewayUnavailableError(answer.status);
    }
    throw this.failure(path, answer);
  }

  /**
   * For the steps that are safe to repeat: asked again, a few times, while no usable answer comes.
   * A refusal (a lost lease, a code) is final at once.
   */
  async repeatable<TReply>(
    path: string,
    body: unknown,
    schema: z.ZodType<TReply>,
    options: HighlightGatewayCallOptions,
  ): Promise<TReply> {
    for (const delayMs of HIGHLIGHT_GATEWAY_RETRY_DELAYS_MS) {
      try {
        return await this.call(path, body, schema, options);
      } catch (error: unknown) {
        if (!(error instanceof HighlightGatewayUnavailableError)) throw error;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    return this.call(path, body, schema, options);
  }

  private failure(path: string, answer: HighlightGatewayAnswer): Error {
    const parsed = highlightGatewayErrorSchema.safeParse(answer.body);
    const refusal = parsed.success ? parsed.data.gatewayCode : undefined;
    this.logger.warn(
      `gateway ${path} status=${String(answer.status)} refusal=${refusal ?? 'none'} code=${parsed.success ? (parsed.data.errorCode ?? 'none') : 'none'}`,
    );
    if (refusal === HighlightGatewayRefusal.LEASE_LOST) return new HighlightLeaseLostError();
    const code = parsed.success ? parsed.data.errorCode : undefined;
    return code === undefined
      ? highlightGatewayFailure(answer.status, refusal)
      : new HighlightError(code);
  }
}
