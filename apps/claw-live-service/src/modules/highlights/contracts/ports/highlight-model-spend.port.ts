import type { ChargePort } from './highlight-charge.port';

/**
 * The part of ChargePort the model gateway needs. Provided by billing under
 * HIGHLIGHT_MODEL_SPEND_PORT.
 */
export type HighlightModelSpendPort = Pick<ChargePort, 'reserveModelSpend' | 'settleSpend'>;
