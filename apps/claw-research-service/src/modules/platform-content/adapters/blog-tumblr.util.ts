export const APEX = 'tumblr.com';
/** Per-blog hosts: a wildcard the lead's fetch layer must honour (see the report). */
export const TUMBLR_HOST_RULE = '*.tumblr.com';
export const RESERVED: ReadonlySet<string> = new Set([
  'www',
  'api',
  'assets',
  'static',
  'at',
  'media',
  'px',
  'vtt',
]);
export const POST_ID = /^\d{5,25}$/u;
