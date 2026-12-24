import { describe, expect, it } from 'vitest';

import { ApiClientError } from '@/services/shared/api-client';
import { pluginConnectionErrorKey } from '@/utilities/plugin-connections.utility';
import { consentErrorKey } from '@/utilities/plugin-consent-card.utility';

const refused = new ApiClientError({ message: 'no', status: 400, code: 'SCOPE_NOT_ALLOWED' });

describe('refused scope', () => {
  it('names the refusal on the consent card', () => {
    expect(consentErrorKey(refused)).toBe('pluginConsent.card.scopeRefused');
  });

  it('names the refusal on the connections page', () => {
    expect(pluginConnectionErrorKey(refused)).toBe(
      'pluginConnect.connections.errors.scopeNotAllowed',
    );
  });

  it('reads any other failure as the general sentence', () => {
    expect(consentErrorKey(new Error('boom'))).toBe('pluginConsent.card.error');
    expect(consentErrorKey(null)).toBe('pluginConsent.card.error');
    expect(consentErrorKey(new ApiClientError({ message: 'x', status: 500, code: 'OTHER' }))).toBe(
      'pluginConsent.card.error',
    );
  });
});
