import { BusinessException } from './business.exception';

/**
 * A written pattern that was not run to an answer. It is never "did not match":
 * that would let a command or content walk past a DENY rule, or reach an
 * AUTO_APPROVE rule that a later DENY should have stopped. Whoever catches errors
 * around a pattern must let this one through.
 */
export class PolicyCheckRefusedException extends BusinessException {}
