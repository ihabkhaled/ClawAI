import { pinnedFetch } from '@claw/shared-utilities';

import type { OutboundResolution, OutboundTransport } from '../types/outbound.types';

/**
 * How a pinned destination is resolved and reached (ADR-245). Production leaves `resolve`
 * empty (the shared resolver asks the operating system) and `pinned` is the shared pinned
 * client. Tests replace both; production never does.
 */
export const outboundResolution: OutboundResolution = { resolve: undefined };

export const outboundTransport: OutboundTransport = { pinned: pinnedFetch };
