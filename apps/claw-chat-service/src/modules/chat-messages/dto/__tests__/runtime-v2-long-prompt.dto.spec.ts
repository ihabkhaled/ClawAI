import { MESSAGE_CONTENT_MAX_CHARS } from '../../constants/message-content.constants';
import { RUNTIME_V2_PROMPT_CHARS } from '../../constants/runtime-v2.constants';
import { runtimeStartSchema } from '../runtime-v2.dto';

/**
 * A run takes a request as long as a plain chat message does, plus the text the client puts around it.
 * It used to stop at 32,768 bytes, so a long paste had to go to the old chat engine.
 */
const start = (extra: Record<string, unknown>): Record<string, unknown> => ({
  schemaVersion: '2.0',
  threadId: 'runtime_thread_00001',
  clientRequestId: 'runtime_request_00001',
  idempotencyKey: 'runtime_idempotency_1',
  prompt: 'What does this error mean?',
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: `sha256:${'b'.repeat(64)}`,
  toolDefinitions: [],
  provider: 'GEMINI',
  model: 'gemini-2.5-flash',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  budget: {
    maxModelTurns: 4,
    maxToolCalls: 4,
    maxToolRounds: 2,
    maxRepairAttempts: 1,
    maxRuntimeMs: 60_000,
    maxOutputBytes: 65_536,
    maxToolResultBytes: 32_768,
  },
  ...extra,
});

describe('runtime start with a long prompt', () => {
  const parse = (prompt: string): boolean =>
    runtimeStartSchema.safeParse(start({ readOnly: true, prompt })).success;

  it.each([32_769, 50_000, MESSAGE_CONTENT_MAX_CHARS, RUNTIME_V2_PROMPT_CHARS])(
    'takes %d characters',
    (length) => {
      expect(parse('a'.repeat(length))).toBe(true);
    },
  );

  it('counts characters, so other alphabets get the same room', () => {
    expect(parse('\u0639'.repeat(MESSAGE_CONTENT_MAX_CHARS))).toBe(true);
  });

  it('refuses one character over the limit', () => {
    expect(parse('a'.repeat(RUNTIME_V2_PROMPT_CHARS + 1))).toBe(false);
  });

  it('refuses a blank prompt', () => {
    expect(parse('   ')).toBe(false);
  });
});
