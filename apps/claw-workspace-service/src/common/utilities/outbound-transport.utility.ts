import { pinnedFetch } from '@claw/shared-utilities';

import type { OutboundTransport } from '../types/outbound.types';

/**
 * The client for a destination the platform did not choose: resolve, check every answer, connect
 * only to a checked address (ADR-245). Tests replace `pinned`; production never does.
 */
export const outboundTransport: OutboundTransport = { pinned: pinnedFetch };
