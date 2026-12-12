import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

import { TunableSettingsZodValidationPipe } from '../tunable-settings-zod-validation.pipe';

const schema = z.object({ name: z.string().min(3), tags: z.array(z.string().min(2)) });

describe('TunableSettingsZodValidationPipe', () => {
  const pipe = new TunableSettingsZodValidationPipe(schema);
  const metadata = { type: 'body' as const };

  it('returns the parsed value', () => {
    expect(pipe.transform({ name: 'abc', tags: ['ok'] }, metadata)).toEqual({
      name: 'abc',
      tags: ['ok'],
    });
  });

  it('answers 400 "Validation failed" with every broken rule grouped by field', () => {
    let caught: unknown;
    try {
      pipe.transform({ name: 'a', tags: ['x', 'y'] }, metadata);
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(BadRequestException);
    const body = (caught as BadRequestException).getResponse() as {
      message: string;
      errors: Record<string, string[]>;
    };
    expect(body.message).toBe('Validation failed');
    expect(Object.keys(body.errors).sort()).toEqual(['name', 'tags.0', 'tags.1']);
  });

  it('names a root-level failure <root>', () => {
    let body: { errors: Record<string, string[]> } | undefined;
    try {
      pipe.transform('not an object', metadata);
    } catch (error: unknown) {
      body = (error as BadRequestException).getResponse() as typeof body;
    }
    expect(Object.keys(body?.errors ?? {})).toEqual(['<root>']);
  });
});
