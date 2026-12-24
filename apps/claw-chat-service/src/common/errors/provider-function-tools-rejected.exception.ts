import { BusinessException } from './business.exception';

/**
 * A provider refused the request because this model takes no function tools (the tools ClawAI offers), whatever the
 * catalog said. The agent loop asks once more with the tools written in the prompt. Not to be confused with
 * `ProviderVendorToolRejectedException`, which is about the vendor's own search, fetch or code tool.
 */
export class ProviderFunctionToolsRejectedException extends BusinessException {}
