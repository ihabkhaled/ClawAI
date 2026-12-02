import type { HighlightModelAdmissionView, HighlightModelRef } from '@claw/shared-types';

import type {
  HighlightModelResult,
  HighlightPickedModelRequest,
  HighlightPlatformModelRequest,
} from '../types/highlight-model.types';

/**
 * Every model call of the pipeline. Provided by models under HIGHLIGHT_MODEL_GATEWAY_PORT.
 *
 * A retried unit must never pay twice. A charge key alone cannot promise that: auth reuses only an
 * open hold and a request id is not unique there, so a unit retried after its call already settled
 * (the lease was lost during a minutes-long call, or the worker stopped for a deploy) would call the
 * provider again and be held and charged again. The gateway therefore keeps its own durable record
 * (table `highlight_model_calls`, unique `requestId`) of every answered picked call.
 */
export type ModelGatewayPort = {
  /** Platform-paid: walks a policy chain; cost goes to HighlightProviderCost. */
  invokePlatform<TReply>(
    request: HighlightPlatformModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>>;
  /**
   * User-billed through chat-service (HIGHLIGHT_MODELS), inside the job's approved maximum.
   *
   * Order, in this order: (1) look the `requestId` up in `highlight_model_calls`; when a record
   * exists, return it with `replayed: true` and do NOT reserve spend or call chat. (2)
   * `ChargePort.reserveSpend` with the call's maximum; PAUSED when the cap would be passed. (3) Call
   * chat with the same `requestId`. (4) Validate the reply against `schema`. (5) Before returning,
   * insert the validated reply and the charged amount under the `requestId` and settle the ticket
   * (`settleSpend`; a cost the call did not disclose counts at the reserved maximum, and the record
   * says so with `costDisclosed: false`). A reply that fails validation is not recorded and settles
   * the ticket at what was disclosed (`null` when nothing was).
   *
   * The pick may be replaced (ADR-255): when the pick itself cannot answer (its provider or model
   * failed, or its reply was unusable after the repair) the gateway asks a replacement under its own
   * request id (`<requestId>:f1`, then `:f2`), records it, and keeps it for the rest of the job. The
   * result's `provider` and `model` name the model that really answered. A replayed record is
   * looked for under every one of those ids first.
   *
   * A replayed record is validated against `schema` again (a schema that changed since refuses a
   * stale record as INVALID_REPLY rather than returning it). On a replay `chargedMicroUsd` is what the
   * original call counted, which the job's total already holds: a caller must never add it again.
   * The one window left is a crash between the provider's answer and the insert in step (5): keep
   * that window to one statement, because a retry there calls chat once more.
   */
  invokePicked<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelResult<TReply>>;
  /** Plan access, price, exposure and vision support of each pick, before a job is created. */
  admitPicks(
    userId: string,
    picks: readonly HighlightModelRef[],
  ): Promise<HighlightModelAdmissionView[]>;
};
