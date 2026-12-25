import { HttpStatus } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HIGHLIGHT_OUTAGE_ERROR_CODES } from '../../contracts/constants/highlight-engine.constants';
import { HIGHLIGHT_ERROR_STATUS } from '../constants/highlight-http.constants';

describe('a model check that could not be made', () => {
  it('is our outage: a 503, never the 422 of a wrong request', () => {
    expect(HIGHLIGHT_ERROR_STATUS[HighlightErrorCode.HIGHLIGHT_MODEL_CHECK_UNAVAILABLE]).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  });

  it('is waited for by a running job like any other outage', () => {
    expect(HIGHLIGHT_OUTAGE_ERROR_CODES).toContain(
      HighlightErrorCode.HIGHLIGHT_MODEL_CHECK_UNAVAILABLE,
    );
  });
});
