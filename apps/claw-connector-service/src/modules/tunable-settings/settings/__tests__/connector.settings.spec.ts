import { describe, expect, it } from 'vitest';

import { connectorSettingsRegistry } from '../connector.settings';

describe('connector settings registry', () => {
  it('seeds the catalogue cap with the value syncs ran with, inside its bounds', () => {
    expect(connectorSettingsRegistry.settings.ollamaCatalogMaxModels).toMatchObject({
      key: 'connector.ollamaCatalogMaxModels',
      default: 250,
      min: 50,
      max: 3000,
    });
  });
});
