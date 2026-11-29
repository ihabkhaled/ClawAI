import { Global, Module } from '@nestjs/common';

/**
 * WP4: platform and picked model calls. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_MODEL_GATEWAY_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 *
 * `invokePicked` records the validated reply and the charged amount in `highlight_model_calls` under
 * the request id before it returns, and returns that record (replayed) for a repeated request id
 * without calling chat. Every priced call reserves spend first (ChargePort.reserveSpend).
 * Contract: contracts/ports/highlight-model-gateway.port.ts.
 */
@Global()
@Module({})
export class HighlightModelsModule {}
