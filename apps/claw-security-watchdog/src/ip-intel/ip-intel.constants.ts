export const ADDRESS_PATH_PATTERN = /^\/api\/admin\/watchdog\/addresses\/([^/]+)$/;
/** The longest textual IPv6 address is 45 characters; percent-encoded colons triple a few of them. */
export const MAX_ADDRESS_PARAM_LENGTH = 135;

/** The uncompressed iptoasn "combined" file is a few tens of megabytes. */
export const MAX_DATABASE_BYTES = 128 * 1024 * 1024;
export const MAX_DATABASE_ROWS = 2_000_000;
export const MAX_TOR_EXIT_BYTES = 2 * 1024 * 1024;
export const MAX_ORGANISATION_LENGTH = 200;

export const ADDRESS_COUNT_CAP = 10_000;
export const ADDRESS_RECENT_CAP = 20;
export const ADDRESS_BAN_CAP = 20;
export const ADDRESS_KIND_CAP = 20;
export const ADDRESS_TEXT_CAP = 300;

/** Whole words of an AS description that name a hosting or cloud company. */
export const CLOUD_PROVIDER_WORDS: readonly string[] = [
  'akamai',
  'alibaba',
  'amazon',
  'aws',
  'choopa',
  'cloudflare',
  'contabo',
  'digitalocean',
  'google',
  'hetzner',
  'leaseweb',
  'linode',
  'microsoft',
  'oracle',
  'ovh',
  'scaleway',
  'tencent',
  'vultr',
];

/** Organisations that publish that they scan the whole internet. A tag only: it excuses nothing. */
export const KNOWN_SCANNER_NAMES: readonly string[] = [
  'binaryedge',
  'censys',
  'driftnet',
  'internet-measurement',
  'leakix',
  'onyphe',
  'rapid7',
  'shadowserver',
  'shodan',
  'stretchoid',
];
