import { createMessageSchema } from '../create-message.dto';

const base = { threadId: 't1', content: 'research solar panels' };

describe('the focus and the smaller report on a send', () => {
  it('accepts a focus up to 300 characters and the smaller-report choice', () => {
    expect(
      createMessageSchema.safeParse({ ...base, focus: 'x'.repeat(300), smallerReport: true })
        .success,
    ).toBe(true);
  });

  it('refuses a longer or empty focus and a non-boolean choice', () => {
    expect(createMessageSchema.safeParse({ ...base, focus: 'x'.repeat(301) }).success).toBe(false);
    expect(createMessageSchema.safeParse({ ...base, focus: '   ' }).success).toBe(false);
    expect(createMessageSchema.safeParse({ ...base, smallerReport: 'yes' }).success).toBe(false);
  });
});
