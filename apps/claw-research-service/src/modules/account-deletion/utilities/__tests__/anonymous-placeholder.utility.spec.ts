import { anonymousPlaceholder } from '../anonymous-placeholder.utility';

describe('anonymousPlaceholder', () => {
  it('is prefixed, random and different every time', () => {
    const first = anonymousPlaceholder();
    const second = anonymousPlaceholder();

    expect(first).toMatch(/^deleted:[0-9a-f-]{36}$/);
    expect(first).not.toBe(second);
  });
});
