import { describe, expect, it } from 'vitest';

import {
  ProviderFunctionToolsRejectedException,
  ProviderVendorToolRejectedException,
} from '../../../../common/errors';
import { toProviderHttpFailure } from '../provider-http-failure.utility';

const failure = (status: number, message: string): unknown =>
  toProviderHttpFailure({
    status,
    body: { error: { message } },
    failureCode: 'PROVIDER_REQUEST_FAILED',
    fallbackMessage: 'The provider refused the request.',
  });

describe('a refusal of our function tools', () => {
  it.each([
    [404, 'No endpoints found that support tool use.'],
    [400, 'This model does not support tools.'],
    [400, '`tools` is not supported with this model'],
    [422, 'Function calling is not enabled for this model'],
  ])('is recognised (%i %s)', (status, message) => {
    expect(failure(status, message)).toBeInstanceOf(ProviderFunctionToolsRejectedException);
  });

  it.each([
    [400, 'tools[0].function.parameters: invalid schema'],
    [500, 'This model does not support tools.'],
    [400, 'messages: at least one message is required'],
  ])('is not confused with another failure (%i %s)', (status, message) => {
    expect(failure(status, message)).not.toBeInstanceOf(ProviderFunctionToolsRejectedException);
  });

  it("leaves a refusal of the vendor's own tool to the vendor-tool retry", () => {
    expect(
      failure(400, 'web_search is not supported; this model does not support tools'),
    ).toBeInstanceOf(ProviderVendorToolRejectedException);
  });
});
