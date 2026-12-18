import { describe, expect, it } from 'vitest';

import { ResearchCatalogImportOutcome } from '@/enums/research-catalog-import-outcome.enum';
import { ApiClientError } from '@/services/shared/api-client';
import { outcomeOfImportFailure } from '@/utilities/research-catalog-import-failure.utility';

const failure = (status: number): ApiClientError => new ApiClientError({ message: 'x', status });

describe('outcomeOfImportFailure', () => {
  it('maps the scan answers and anything else', () => {
    expect(outcomeOfImportFailure(failure(413))).toBe(ResearchCatalogImportOutcome.TOO_LARGE);
    expect(outcomeOfImportFailure(failure(422))).toBe(ResearchCatalogImportOutcome.REFUSED);
    expect(outcomeOfImportFailure(failure(503))).toBe(ResearchCatalogImportOutcome.SCANNER_DOWN);
    expect(outcomeOfImportFailure(failure(500))).toBe(ResearchCatalogImportOutcome.FAILED);
    expect(outcomeOfImportFailure(new Error('network'))).toBe(ResearchCatalogImportOutcome.FAILED);
  });
});
