export const DELIVERY_PENDING_KEY = 'delivery:pending';
export const DELIVERY_RATE_KEY = 'delivery:rate';
export const DELIVERY_AUDIT_RESOURCE = 'file_delivery';
export const DRIVE_UPLOAD_URL =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink';
// invariant(unit): seconds in an hour
export const DELIVERY_SECONDS_PER_HOUR = 3600;
// invariant(unit): seconds in a day
export const DELIVERY_SECONDS_PER_DAY = 86_400;
// invariant(unit): milliseconds in a second
export const DELIVERY_MS_PER_SECOND = 1000;
// invariant(security): memory guard, room for the JSON and extracted text around the base64 bytes of one answer
export const DELIVERY_CONTENT_OVERHEAD_BYTES = 8_000_000;
export const DELIVERY_FILE_ID_PATTERN = /^[\w-]{1,64}$/;
// invariant(unit): decimal megabyte, as the size settings are written
export const DELIVERY_BYTES_PER_MB = 1_000_000;
// invariant(provider-limit): mail clients and Drive take longer names, but not all of them
export const DELIVERY_FILENAME_MAX_CHARS = 200;
// invariant(wire): how long both edges wait for one confirm, so a send older than this has no one waiting for it
export const DELIVERY_IN_FLIGHT_MS = 1_200_000;
// invariant(security): burst guard of the HTTP routes; the per-user hourly and daily limits are settings
export const DELIVERY_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
