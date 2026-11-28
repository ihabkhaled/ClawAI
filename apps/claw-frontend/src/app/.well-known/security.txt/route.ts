import { ROUTES } from '@/constants/routes.constants';
import {
  SECURITY_TXT_LANGUAGES,
  SECURITY_TXT_VALIDITY_DAYS,
} from '@/constants/seo-discovery.constants';
import { MS_PER_DAY } from '@/constants/usage-analytics.constants';
import { getSiteUrl, shouldNoIndexEverything } from '@/lib/site/site-config';

// Derived from runtime SITE_URL, like llms.txt; Expires moves with the clock.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  if (shouldNoIndexEverything()) {
    return new Response('Not found', { status: 404 });
  }
  const siteUrl = getSiteUrl();
  const expires = new Date(Date.now() + SECURITY_TXT_VALIDITY_DAYS * MS_PER_DAY);
  const body = [
    `Contact: ${siteUrl}${ROUTES.CONTACT}`,
    `Expires: ${expires.toISOString()}`,
    `Preferred-Languages: ${SECURITY_TXT_LANGUAGES}`,
    `Canonical: ${siteUrl}/.well-known/security.txt`,
    '',
  ].join('\n');
  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
