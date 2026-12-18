import { OLLAMA_WEB_SEARCH_DEFAULT_BASE } from '../../../common/constants/search.constants';

export const DEFAULT_SEARCH_PROVIDER_NAME = 'Ollama Web Search';
export const DEFAULT_SEARCH_PROVIDER_DESCRIPTION =
  'Built-in web search provider for research mode and browse workflows.';
export const DEFAULT_SEARCH_PROVIDER_BASE_URL = OLLAMA_WEB_SEARCH_DEFAULT_BASE;
export const DEFAULT_SEARCH_PROVIDER_PRIORITY = 10;
// Seed (frozen in the tunables baseline): the first-boot timeout of the built-in provider row; the row's own timeout field is what an admin edits (audited, per provider).
export const DEFAULT_SEARCH_PROVIDER_TIMEOUT_MS = 10_000;
