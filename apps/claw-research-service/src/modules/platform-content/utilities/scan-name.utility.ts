import { PLATFORM_CONTENT_ACCEPT_HTML } from '../constants/platform-content.constants';
import type { PlatformContentScanName } from '../types/platform-content-scan.types';

/** The name and type the scanner judges a body under, from what was asked for. */
export function scanNameFor(accept: string): PlatformContentScanName {
  if (accept.startsWith('text/vtt')) {
    return { filename: 'platform-content.txt', mimeType: 'text/plain' };
  }
  if (accept.includes('json')) {
    return { filename: 'platform-content.json', mimeType: 'application/json' };
  }
  if (accept.includes('xml') || accept.includes('atom') || accept.includes('rss')) {
    return { filename: 'platform-content.xml', mimeType: 'application/xml' };
  }
  return { filename: 'platform-content.html', mimeType: PLATFORM_CONTENT_ACCEPT_HTML };
}
