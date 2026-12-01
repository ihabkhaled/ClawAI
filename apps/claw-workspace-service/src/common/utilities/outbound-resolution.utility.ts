import type { OutboundResolution } from '../types/outbound.types';

/**
 * How a pinned destination is resolved (ADR-245). Production leaves it empty, so the shared
 * resolver asks the operating system. Tests replace `resolve`; production never does.
 */
export const outboundResolution: OutboundResolution = { resolve: undefined };
