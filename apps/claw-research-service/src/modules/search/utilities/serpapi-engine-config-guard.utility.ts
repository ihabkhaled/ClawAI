import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors/business.exception';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { serpApiEngineConfigProblem } from './serpapi-engine.utility';

/**
 * Save-time check of a SerpApi row's `engine` and `queryParam` (other kinds are not looked at). An engine
 * outside the allow-list, or a query parameter that is not a plain name, is refused with a fixed sentence.
 */
export function assertSerpApiEngineConfig(
  kind: SearchProviderKind | string,
  publicConfig: Record<string, unknown> | undefined,
): void {
  if (kind !== SearchProviderKind.SERPAPI || publicConfig === undefined) {
    return;
  }
  const problem = serpApiEngineConfigProblem(publicConfig);
  if (problem !== null) {
    throw new BusinessException(
      'research.search_provider.serpapi_engine_invalid',
      ResearchErrorCode.CONFIG_INVALID,
      HttpStatus.BAD_REQUEST,
      { reason: problem },
    );
  }
}
