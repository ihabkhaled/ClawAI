import { RUNTIME_V2_TOOL_CATALOG_ENTRIES } from '../../constants/runtime-v2.constants';
import { runtimeStartSchema } from '../runtime-v2.dto';

/**
 * A run may have no tool at all only when it is read-only: a plain question, a helper call and an untrusted
 * workspace have nothing to offer. Every other run keeps the minimum of one tool.
 */
const tool = (name: string, riskClasses: string[]): Record<string, unknown> => ({
  schemaVersion: '2.0',
  name,
  version: '1.0.0',
  description: `The ${name} tool.`,
  operations: ['run'],
  riskClasses,
  targetIds: ['runtime_target_00001'],
  inputSchema: { type: 'object', additionalProperties: false },
});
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

describe('runtime start with an empty tool catalog', () => {
  it('is accepted when the run is read-only', () => {
    const parsed = runtimeStartSchema.safeParse(start({ readOnly: true }));

    expect(parsed.success).toBe(true);
  });

  it.each([{}, { readOnly: false }, { researchMode: 'SEARCH' }, { workspaceContext: 'x' }])(
    'is refused when the run is not read-only: %o',
    (extra) => {
      const parsed = runtimeStartSchema.safeParse(start(extra));

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'too_small', path: ['toolDefinitions'] }),
        ]),
      );
    },
  );

  it.each(['true', 1, null])('does not take %o for read-only', (readOnly) => {
    expect(runtimeStartSchema.safeParse(start({ readOnly })).success).toBe(false);
  });

  it('still needs the field itself', () => {
    const { toolDefinitions: _omitted, ...without } = start({ readOnly: true });

    expect(runtimeStartSchema.safeParse(without).success).toBe(false);
  });

  it('keeps the upper limit for a read-only run', () => {
    const many = Array.from({ length: RUNTIME_V2_TOOL_CATALOG_ENTRIES + 1 }, (_, index) =>
      tool(`workspace.tool_${String(index)}`, ['inspect']),
    );

    expect(
      runtimeStartSchema.safeParse(start({ readOnly: true, toolDefinitions: many })).success,
    ).toBe(false);
  });

  it('admits a read-only run that sends write tools: the loop refuses them, not admission', () => {
    const definitions = [tool('shell.run', ['process'])];

    expect(
      runtimeStartSchema.safeParse(start({ readOnly: true, toolDefinitions: definitions })).success,
    ).toBe(true);
  });
});
