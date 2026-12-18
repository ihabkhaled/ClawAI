import {
  RESEARCH_CATALOG_HTTP_REFUSED,
  RESEARCH_CATALOG_HTTP_TOO_LARGE,
  RESEARCH_CATALOG_HTTP_UNAVAILABLE,
} from '@/constants/research-catalog-tools.constants';
import { ResearchCatalogImportOutcome } from '@/enums/research-catalog-import-outcome.enum';
import { ApiClientError } from '@/services/shared/api-client';

/** Maps a failed import or preview to the sentence the admin sees (too large, not clean, scanner down, other). */
export function outcomeOfImportFailure(error: unknown): ResearchCatalogImportOutcome {
  if (!(error instanceof ApiClientError)) {
    return ResearchCatalogImportOutcome.FAILED;
  }
  if (error.status === RESEARCH_CATALOG_HTTP_TOO_LARGE) {
    return ResearchCatalogImportOutcome.TOO_LARGE;
  }
  if (error.status === RESEARCH_CATALOG_HTTP_REFUSED) {
    return ResearchCatalogImportOutcome.REFUSED;
  }
  return error.status === RESEARCH_CATALOG_HTTP_UNAVAILABLE
    ? ResearchCatalogImportOutcome.SCANNER_DOWN
    : ResearchCatalogImportOutcome.FAILED;
}
