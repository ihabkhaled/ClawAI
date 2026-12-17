import 'reflect-metadata';
import { describe, expect, it } from 'vitest';

import { SearchProviderController } from '../search-provider.controller';

describe('SearchProviderController kinds routes', () => {
  const controller = new SearchProviderController({} as never, {} as never);

  it('serves the label list and the admin details', () => {
    expect(controller.kinds().length).toBeGreaterThan(0);
    expect(controller.kindDetails().every((entry) => 'defaultBaseUrl' in entry)).toBe(true);
  });

  it('is declared before :id so "kinds" is never read as a provider id', () => {
    const order = Object.getOwnPropertyNames(SearchProviderController.prototype);

    expect(order.indexOf('kinds')).toBeLessThan(order.indexOf('getOne'));
    expect(order.indexOf('kindDetails')).toBeLessThan(order.indexOf('getOne'));
  });
});
