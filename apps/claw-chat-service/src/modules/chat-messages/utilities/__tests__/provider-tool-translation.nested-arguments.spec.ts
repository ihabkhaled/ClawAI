import { ProviderToolDialect } from '../../../../common/enums';
import { BusinessException } from '../../../../common/errors';
import { RUNTIME_V2_TRUNCATED_TOOL_CALL_MARKER } from '../../constants/runtime-v2-model-output.constants';
import type { ToolDefinitionDto } from '../../dto/runtime-v2.dto';
import { isTruncatedToolRequest } from '../runtime-v2-failure.utility';
import { normalizeToolCalls, translateToolCatalog } from '../provider-tool-translation.utility';

const TARGET = 'target:workspace';
const DEFINITION = {
  schemaVersion: '2.0',
  name: 'workspace.files',
  version: '2.0.0',
  description: 'Workspace files.',
  operations: ['list', 'create'],
  riskClasses: ['inspect', 'workspace-write'],
  targetIds: [TARGET],
  inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
} as unknown as ToolDefinitionDto;

function caughtError(action: () => unknown): unknown {
  try {
    action();
    return undefined;
  } catch (error: unknown) {
    return error;
  }
}

function run(dialect: ProviderToolDialect, input: unknown) {
  const { lookup } = translateToolCatalog([DEFINITION], dialect);
  const entry =
    dialect === ProviderToolDialect.ANTHROPIC
      ? { type: 'tool_use', id: 'c1', name: 'workspace_files', input }
      : { id: 'c1', function: { name: 'workspace_files', arguments: input } };
  return normalizeToolCalls([entry], dialect, lookup)[0]?.arguments;
}

const FIELDS = { path: 'a.txt', text: 'hello' };
const anthropic = (input: unknown) => run(ProviderToolDialect.ANTHROPIC, input);
const base = { operation: 'create', targetId: TARGET };

describe('readCallShape nested arguments', () => {
  it('parses arguments given as a JSON string', () => {
    expect(anthropic({ ...base, arguments: JSON.stringify(FIELDS) })).toEqual(FIELDS);
  });

  it('reads the fields beside operation when arguments is an empty object', () => {
    expect(anthropic({ ...base, arguments: {}, ...FIELDS })).toEqual(FIELDS);
  });

  it('keeps one repair for malformed but complete JSON text', () => {
    const error = caughtError(() => anthropic({ ...base, arguments: '{"path": "a.txt",}' }));
    expect(error).toBeInstanceOf(BusinessException);
    expect(isTruncatedToolRequest(error)).toBe(false);
  });

  it('reports a JSON string cut off mid-string as a truncated tool call', () => {
    const error = caughtError(() => anthropic({ ...base, arguments: '{"path":"a","content":"x' }));
    expect(error).toBeInstanceOf(BusinessException);
    expect(isTruncatedToolRequest(error)).toBe(true);
    expect((error as Error).message.startsWith(RUNTIME_V2_TRUNCATED_TOOL_CALL_MARKER)).toBe(true);
  });

  it('reports a JSON string cut off mid-object as a truncated tool call', () => {
    const error = caughtError(() =>
      anthropic({ ...base, arguments: '{"path":"a","content":"x","mode' }),
    );
    expect(isTruncatedToolRequest(error)).toBe(true);
  });

  it('reports a nested string payload cut off mid-string as a truncated tool call (OpenAI)', () => {
    const payload = `{"operation":"create","targetId":"${TARGET}","arguments":"{\\"path\\":\\"a\\",\\"content\\":\\"x`;
    const error = caughtError(() => run(ProviderToolDialect.OPENAI, payload));
    expect(isTruncatedToolRequest(error)).toBe(true);
  });

  it('throws for an array', () => {
    expect(() => anthropic({ ...base, arguments: [FIELDS] })).toThrow(BusinessException);
    expect(() => anthropic({ ...base, arguments: [FIELDS] })).toThrow(/were not an object/);
  });

  it('keeps the normal nested object', () => {
    expect(anthropic({ ...base, arguments: FIELDS })).toEqual(FIELDS);
  });

  it('keeps {} for an operation that takes no arguments', () => {
    expect(anthropic({ operation: 'list', targetId: TARGET, arguments: {} })).toEqual({});
  });

  it('parses a string payload whose arguments is itself a string (OpenAI)', () => {
    const payload = JSON.stringify({ ...base, arguments: JSON.stringify(FIELDS) });
    expect(run(ProviderToolDialect.OPENAI, payload)).toEqual(FIELDS);
  });
});
