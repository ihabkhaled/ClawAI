import { describe, expect, it } from 'vitest';
import { modelsByKindQuerySchema } from '../models-by-kind-query.dto';

describe('modelsByKindQuerySchema', () => {
  it('reads a comma list, upper-cases it and drops repeats', () => {
    const parsed = modelsByKindQuerySchema.parse({ kinds: 'image, video,IMAGE' });
    expect(parsed.kinds).toEqual(['IMAGE', 'VIDEO']);
  });

  it('refuses CHAT, an unknown kind, an empty list and a missing value', () => {
    expect(modelsByKindQuerySchema.safeParse({ kinds: 'CHAT' }).success).toBe(false);
    expect(modelsByKindQuerySchema.safeParse({ kinds: 'IMAGE,NOPE' }).success).toBe(false);
    expect(modelsByKindQuerySchema.safeParse({ kinds: '' }).success).toBe(false);
    expect(modelsByKindQuerySchema.safeParse({}).success).toBe(false);
  });
});
