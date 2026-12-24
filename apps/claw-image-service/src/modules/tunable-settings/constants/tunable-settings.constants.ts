/** The `serviceName` of the `settings.changed` audit line. */
export const TUNABLE_SETTINGS_AUDIT_SERVICE_NAME = 'image-service';

/** Under `/api/v1/admin/media`, the nginx location that already points at image-service. */
export const TUNABLE_SETTINGS_ROUTE_PREFIX = 'admin/media/tunable-settings';

export const MEDIA_SETTINGS_SCOPE = 'media';

/** The `claw_image_settings_*` metric series. */
export const IMAGE_SETTINGS_METRICS_PREFIX = 'claw_image';

export const MEDIA_SETTINGS_GROUP = {
  switches: 'Media: switches',
  video: 'Media: video',
  videoLimits: 'Media: video limits and money',
  images: 'Media: pictures',
  audio: 'Media: speech and music',
  check: 'Media: quality check',
  pricing: 'Media: pricing',
} as const;
