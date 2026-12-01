import type { ProviderMediaResolution } from '../types/provider-media-download.types';

export const PROVIDER_IMAGE_DOWNLOAD_TIMEOUT_MS = 60_000;

/** A generated clip or image larger than this is not downloaded into memory. */
export const PROVIDER_MEDIA_MAX_BYTES = 256 * 1024 * 1024;

/** The code a download that ran out of time carries, one the failure classifier knows. */
export const PROVIDER_MEDIA_TIMEOUT_CODE = 'ECONNABORTED';

/** The code a link whose host does not resolve carries, one the failure classifier knows. */
export const PROVIDER_MEDIA_UNRESOLVED_CODE = 'ENOTFOUND';

/** How a media link's host is resolved. Tests replace `resolve`; production never does. */
export const providerMediaResolution: ProviderMediaResolution = { resolve: undefined };
