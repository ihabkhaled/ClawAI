export const COMFYUI_SYSTEM_STATS_PATH = '/system_stats';
export const COMFYUI_OBJECT_INFO_PATH = '/object_info';
export const COMFYUI_HEALTH_TIMEOUT_MS = 5000;
export const COMFYUI_DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes for large weights
export const COMFYUI_DOWNLOAD_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB per chunk
export const COMFYUI_DEFAULT_FAMILY = 'comfyui';
// Weight downloads are verified (ADR-261). Redirects are followed by hand, each hop checked.
export const COMFYUI_DOWNLOAD_MAX_REDIRECTS = 5;
export const COMFYUI_DOWNLOAD_IDLE_TIMEOUT_MS = 2 * 60 * 1000; // a silent socket is dropped
// A body longer than the pinned size + this is cut off; the SHA-256 is the real check.
export const COMFYUI_DOWNLOAD_SIZE_TOLERANCE_BYTES = 1024 * 1024;
export const COMFYUI_SHA256_PATTERN = /^[0-9a-f]{64}$/;
export const COMFYUI_REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
// Hugging Face's own domains; a CDN host is a subdomain of one of them.
export const COMFYUI_CDN_HOST_SUFFIXES: readonly string[] = ['.huggingface.co', '.hf.co'];
// A download needs its declared size plus this much free on the volume, or it is refused up front.
export const COMFYUI_DISK_SPACE_MARGIN_BYTES = 1024 * 1024 * 1024;
// A leftover `<file>.<id>.partial` older than this is a crashed download and is deleted at pull start.
export const COMFYUI_STALE_PARTIAL_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const COMFYUI_PARTIAL_SUFFIX = '.partial';
