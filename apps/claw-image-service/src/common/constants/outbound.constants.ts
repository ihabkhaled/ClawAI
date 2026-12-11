import type { PinnedAxiosOptions } from '@claw/shared-utilities';

/** How a connector's base URL is resolved (ADR-245). Tests replace `resolve`; production never does. */
export const connectorResolution: PinnedAxiosOptions = { resolve: undefined };
