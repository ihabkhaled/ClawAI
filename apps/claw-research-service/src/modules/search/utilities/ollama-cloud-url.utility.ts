import { OLLAMA_CLOUD_HOSTNAME } from '../../../common/constants/search.constants';

/**
 * True only for Ollama's own cloud over https (empty means the default, which is the cloud).
 * A key borrowed from the connector must never reach any other host.
 */
export function isOllamaCloudBaseUrl(baseUrl: string): boolean {
  if (baseUrl.trim() === '') {
    return true;
  }
  const url = URL.parse(baseUrl.trim());
  return (
    url?.protocol === 'https:' &&
    (url.hostname === OLLAMA_CLOUD_HOSTNAME || url.hostname.endsWith(`.${OLLAMA_CLOUD_HOSTNAME}`))
  );
}
