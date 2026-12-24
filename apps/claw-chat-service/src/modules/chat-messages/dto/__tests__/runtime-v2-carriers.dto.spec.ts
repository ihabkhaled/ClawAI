import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { RUNTIME_V2_WORKSPACE_CONTEXT_CEILING_BYTES } from '../../constants/runtime-v2.constants';
import { RUNTIME_V2_WORKSPACE_CONTEXT_TOO_LARGE_CODE } from '../../constants/runtime-v2-admission.constants';
import { runtimeStartSchema } from '../runtime-v2.dto';

const id = 'runtime_identifier_0001';
const hash = `sha256:${'a'.repeat(64)}`;
const base = {
  schemaVersion: '2.0',
  threadId: id,
  clientRequestId: 'runtime_request_00001',
  idempotencyKey: 'runtime_idempotency_1',
  prompt: 'Inspect the workspace fixture.',
  manifestHash: hash,
  toolCatalogHash: hash,
  toolDefinitions: [
    {
      schemaVersion: '2.0',
      name: 'workspace.read',
      version: '1.0.0',
      description: 'Read a bounded fixture.',
      operations: ['read'],
      riskClasses: ['inspect'],
      targetIds: [id],
      inputSchema: { type: 'object', additionalProperties: false },
    },
  ],
  provider: 'OLLAMA',
  model: 'qwen3:1.7b',
  epochs: { account: 1, workspace: 2, target: 3, policy: 4 },
  budget: {
    maxModelTurns: 4,
    maxToolCalls: 4,
    maxToolRounds: 2,
    maxRepairAttempts: 1,
    maxRuntimeMs: 60_000,
    maxOutputBytes: 65_536,
    maxToolResultBytes: 32_768,
  },
};

describe('Runtime V2 start carriers', () => {
  it('parses an old payload to the same object, with no new key', () => {
    const parsed = runtimeStartSchema.parse(base);
    expect(parsed).toEqual(base);
    for (const key of [
      'workspaceContext',
      'researchMode',
      'researchProviderId',
      'routingMode',
      'clientIntent',
      'readOnly',
    ]) {
      expect(Object.keys(parsed)).not.toContain(key);
    }
  });

  it('accepts every new field and keeps its value', () => {
    const parsed = runtimeStartSchema.parse({
      ...base,
      workspaceContext: 'file a.ts\nconst a = 1;',
      researchMode: ResearchMode.SEARCH,
      researchProviderId: 'provider-1',
      routingMode: 'LOW_LATENCY',
      clientIntent: 'explain',
      readOnly: true,
    });
    expect(parsed.workspaceContext).toBe('file a.ts\nconst a = 1;');
    expect(parsed.researchMode).toBe(ResearchMode.SEARCH);
    expect(parsed.researchProviderId).toBe('provider-1');
    expect(parsed.routingMode).toBe('LOW_LATENCY');
    expect(parsed.clientIntent).toBe('explain');
    expect(parsed.readOnly).toBe(true);
  });

  it.each([
    ['workspaceContext', 42],
    ['workspaceContext', ''],
    ['researchMode', 'EVERYTHING'],
    ['researchMode', 3],
    ['researchProviderId', 'p'.repeat(65)],
    ['researchProviderId', 5],
    ['routingMode', 'FASTEST'],
    ['routingMode', 1],
    ['clientIntent', 'x'.repeat(20_001)],
    ['clientIntent', {}],
    ['readOnly', 'true'],
    ['readOnly', 1],
  ])('refuses %s = %j', (field, value) => {
    expect(runtimeStartSchema.safeParse({ ...base, [field]: value }).success).toBe(false);
  });

  it('keeps the other keys strict', () => {
    expect(runtimeStartSchema.safeParse({ ...base, readonly: true }).success).toBe(false);
  });

  it('counts the context ceiling in bytes and refuses above it with a code', () => {
    const atCeiling = 'a'.repeat(RUNTIME_V2_WORKSPACE_CONTEXT_CEILING_BYTES);
    expect(runtimeStartSchema.safeParse({ ...base, workspaceContext: atCeiling }).success).toBe(
      true,
    );
    const over = runtimeStartSchema.safeParse({ ...base, workspaceContext: `${atCeiling}a` });
    expect(over.success).toBe(false);
    expect(JSON.stringify(over.error?.issues)).toContain(
      RUNTIME_V2_WORKSPACE_CONTEXT_TOO_LARGE_CODE,
    );
  });

  it('counts multi-byte characters as bytes, not characters', () => {
    // 3 bytes each: well under the ceiling in characters, over it in bytes.
    const characters = Math.floor(RUNTIME_V2_WORKSPACE_CONTEXT_CEILING_BYTES / 3) + 1;
    const context = '\u20ac'.repeat(characters);
    expect(context.length).toBeLessThan(RUNTIME_V2_WORKSPACE_CONTEXT_CEILING_BYTES);
    expect(runtimeStartSchema.safeParse({ ...base, workspaceContext: context }).success).toBe(
      false,
    );
  });

  it('strips NUL bytes and refuses a context that is only NUL bytes', () => {
    expect(
      runtimeStartSchema.parse({ ...base, workspaceContext: 'a\u0000b' }).workspaceContext,
    ).toBe('ab');
    expect(
      runtimeStartSchema.safeParse({ ...base, workspaceContext: '\u0000\u0000' }).success,
    ).toBe(false);
  });
});
