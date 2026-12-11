import type { PinnedAxiosOptions } from '@claw/shared-utilities';

/** How a transcription connector's base URL is resolved (ADR-245). Tests replace `resolve`. */
export const transcriptionResolution: PinnedAxiosOptions = { resolve: undefined };
