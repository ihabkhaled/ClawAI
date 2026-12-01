import { describe, expect, it } from 'vitest';

import { HighlightModelApiStyle } from '../highlight-model-api-style.enum';
import {
  PLATFORM_MODEL_API_STYLE_BY_CONNECTOR,
  platformModelApiStyleFor,
} from '../platform-model-api-style.constants';

describe('platformModelApiStyleFor', () => {
  it('derives the request style of the two connectors a platform-paid client can dial', () => {
    expect(platformModelApiStyleFor('GEMINI')).toBe(HighlightModelApiStyle.OPENAI_COMPAT);
    expect(platformModelApiStyleFor('OLLAMA')).toBe(HighlightModelApiStyle.OLLAMA);
    expect([...PLATFORM_MODEL_API_STYLE_BY_CONNECTOR.keys()].sort()).toEqual(['GEMINI', 'OLLAMA']);
  });

  it.each(['OPENAI', 'gemini', 'local-ollama', '', 'constructor', 'toString', '__proto__'])(
    'knows no style for %s',
    (connector) => {
      expect(platformModelApiStyleFor(connector)).toBeNull();
    },
  );
});
