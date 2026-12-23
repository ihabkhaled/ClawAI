import { isHttpsUrl } from '@/utilities/plugin-servers.utility';

const BLANK_PAGE = 'about:blank';
const NEW_TAB = '_blank';

/**
 * Opens an empty tab. It must run inside the click itself: a tab opened later, after the server
 * answered, is a popup the browser blocks. The tab gets no way back to this page.
 */
export function openSignInPlaceholder(): Window | null {
  const placeholder = window.open(BLANK_PAGE, NEW_TAB);
  if (placeholder !== null) {
    placeholder.opener = null;
  }
  return placeholder;
}

/** Sends the placeholder to the provider's page. False when there is no tab left or the address is not https. */
export function navigateSignIn(placeholder: Window | null, authorizeUrl: string): boolean {
  if (placeholder === null || placeholder.closed || !isHttpsUrl(authorizeUrl)) {
    return false;
  }
  placeholder.location.replace(authorizeUrl);
  return true;
}

/** Sends the placeholder to a page of this site (a key to paste). False when there is no tab left. */
export function navigateToSitePage(placeholder: Window | null, path: string): boolean {
  if (placeholder === null || placeholder.closed) {
    return false;
  }
  placeholder.location.replace(`${window.location.origin}${path}`);
  return true;
}

/** Closes a placeholder that never got an address, so a failed start leaves no blank tab behind. */
export function closeSignInPlaceholder(placeholder: Window | null): void {
  if (placeholder !== null && !placeholder.closed) {
    placeholder.close();
  }
}

/** The platform connections page, in its own tab so the message being written is not lost. */
export function openConnectionsPage(address: string): void {
  window.open(address, NEW_TAB, 'noopener');
}
