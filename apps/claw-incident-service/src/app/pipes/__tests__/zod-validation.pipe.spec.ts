import { HttpException } from '@nestjs/common';
import { z } from 'zod';

import { ZodValidationPipe } from '../zod-validation.pipe';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(z.strictObject({ name: z.string() }));
  const metadata = { type: 'body' } as const;

  it('returns the parsed value', () => {
    expect(pipe.transform({ name: 'ok' }, metadata)).toEqual({ name: 'ok' });
  });

  it('refuses with a fixed body that never quotes the input', () => {
    let caught: unknown;
    try {
      pipe.transform({ name: 'ok', 'private text': 1 }, metadata);
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getResponse()).toEqual({
      message: 'Request is not valid',
      code: 'INCIDENT_REQUEST_INVALID',
      statusCode: 400,
    });
  });
});
