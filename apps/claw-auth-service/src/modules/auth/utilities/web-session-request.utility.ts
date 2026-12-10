import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { resolveCorsOrigins } from '../../../common/utilities/cors-origins.utility';
import {
  BROWSER_TOKEN_REFUSED_ERROR_CODE,
  BROWSER_TOKEN_REFUSED_ERROR_MESSAGE,
  CROSS_SITE_FETCH_SITE,
  WEB_PAGE_FETCH_SITES,
  WEB_SESSION_HEADER,
  WEB_SESSION_HEADER_VALUE,
  WEB_SESSION_REFUSED_ERROR_CODE,
  WEB_SESSION_REFUSED_ERROR_MESSAGE,
} from '../constants/web-session.constants';
import type { RequestHeaders } from '../types/session.types';

/**
 * Whether a web page sent this request. Both headers are set by the browser and
 * cannot be removed or changed by page script: every POST from a page carries
 * `Origin`, and a current browser adds `Sec-Fetch-Site`. VS Code, the command
 * line and API clients send neither.
 */
export function isWebPageRequest(headers: RequestHeaders): boolean {
  if (headers['origin'] !== undefined) {
    return true;
  }
  const site = firstValue(headers['sec-fetch-site']);
  return site !== undefined && WEB_PAGE_FETCH_SITES.includes(site);
}

/**
 * The CSRF check for a request that sets or spends the refresh cookie: our
 * custom header, not a cross-site fetch, and an `Origin` that is either a
 * configured one or the very host the request arrived at.
 */
export function assertOwnWebAppRequest(headers: RequestHeaders): void {
  const origin = firstValue(headers['origin']);
  const { [WEB_SESSION_HEADER]: marker } = headers;
  const trusted =
    firstValue(marker) === WEB_SESSION_HEADER_VALUE &&
    firstValue(headers['sec-fetch-site']) !== CROSS_SITE_FETCH_SITE &&
    origin !== undefined &&
    (resolveCorsOrigins().includes(origin) || isSameHost(origin, firstValue(headers['host'])));
  if (!trusted) {
    throw new BusinessException(
      WEB_SESSION_REFUSED_ERROR_MESSAGE,
      WEB_SESSION_REFUSED_ERROR_CODE,
      HttpStatus.FORBIDDEN,
    );
  }
}

/** For routes that return a refresh token in the body: a web page may never read one. */
export function assertNotWebPageRequest(headers: RequestHeaders): void {
  if (isWebPageRequest(headers)) {
    throw new BusinessException(
      BROWSER_TOKEN_REFUSED_ERROR_MESSAGE,
      BROWSER_TOKEN_REFUSED_ERROR_CODE,
      HttpStatus.FORBIDDEN,
    );
  }
}

/** `Host` comes from nginx (`$host`), so the port is not compared; the scheme must be HTTPS. */
function isSameHost(origin: string, host: string | undefined): boolean {
  if (host === undefined) {
    return false;
  }
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' && url.hostname === new URL(`https://${host}`).hostname;
  } catch {
    return false;
  }
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
