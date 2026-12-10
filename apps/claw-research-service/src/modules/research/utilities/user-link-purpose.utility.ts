import { FetchPurpose } from '../../fetch/enums/fetch-purpose.enum';
import { canonicalUrlKey } from './fetch-targets.utility';

/** How a URL written in the request is fetched: the user's own link, or an ordinary page. */
export function purposeOfRequestedUrl(
  url: string,
  userLinkUrls: readonly string[] | undefined,
): FetchPurpose {
  const wanted = canonicalUrlKey(url);
  return (userLinkUrls ?? []).some((own) => canonicalUrlKey(own) === wanted)
    ? FetchPurpose.USER_LINK
    : FetchPurpose.PAGE;
}
