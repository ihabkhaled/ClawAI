import { describe, expect, it } from 'vitest';

import { SPEC_WRITER_SHAPES } from '../constants/writer-prompts.constants';

/** A shape the renderer can draw but the writer never heard of is a request that always fails. */
describe('what the writers are told they can ask for', () => {
  it.each(['png', 'svg'])('a bar code, with its number left alone (%s)', (format) => {
    const shape = SPEC_WRITER_SHAPES.get(format) ?? '';

    expect(shape).toContain(
      '{"type":"barcode","text":"the exact number or text","format":"ean13"|"ean8"|"upca"|"code128"}',
    );
    expect(shape).toMatch(/leave format out unless the user names it/iu);
    expect(shape).toMatch(/never correct or complete the number/iu);
  });

  it('the language a chart writes its numbers in', () => {
    expect(SPEC_WRITER_SHAPES.get('png')).toContain('"locale":"');
  });

  it('the first Monday or the last Friday of every month', () => {
    const shape = SPEC_WRITER_SHAPES.get('ics') ?? '';

    expect(shape).toContain('"1MO"');
    expect(shape).toContain('"-1FR"');
    expect(shape).toContain('MONTHLY, and only there');
  });
});
