import { useEffect, useState } from 'react';

import { oauthRedirectUri } from '@/utilities/plugin-oauth.utility';

/** The address to register with a provider, known only once the page is in the browser (empty before). */
export function usePluginCallbackAddress(): string {
  const [address, setAddress] = useState('');
  useEffect(() => {
    setAddress(oauthRedirectUri(window.location.host));
  }, []);
  return address;
}
