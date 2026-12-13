import type { HighlightChargeOutcome } from '../types/highlight-charge.types';
import type {
  HighlightPlatformCall,
  HighlightPlatformWork,
} from '../types/highlight-platform-charge.types';

/**
 * The user's wallet pays the platform steps of the quality wave at their real reported cost (ADR-303),
 * through the fixed-charge path the plan fees use. Provided by billing under
 * HIGHLIGHT_PLATFORM_CHARGE_PORT; API role only (the worker asks the gateway).
 *
 * `run` reserves the step's largest charge against the job's approved maximum BEFORE `work` sends
 * anything, holds it in the wallet, runs `work`, and settles what the provider reported (never more
 * than the reserved maximum). PAUSED (the work did not run): the approved maximum or the wallet
 * refused; a step that is optional is skipped by its caller. A request id already charged runs the
 * work again and charges nothing. A call that is not usable, whose cost is unknown or that threw
 * charges nothing and leaves its key free for a later usable answer. A Free job, or a step with no
 * published price to quote, runs the work and charges nothing.
 */
export type HighlightPlatformChargePort = {
  run<TValue>(
    call: HighlightPlatformCall,
    work: () => Promise<HighlightPlatformWork<TValue>>,
  ): Promise<HighlightChargeOutcome<TValue>>;
};
