import { ProviderToolDialect } from '../../../../common/enums';
import { BusinessException } from '../../../../common/errors';
import type { ToolDefinitionDto } from '../../dto/runtime-v2.dto';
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

  it('throws MODEL_TOOL_ARGUMENT_INVALID for broken JSON text', () => {
    expect(() => anthropic({ ...base, arguments: '{"path": "a.txt' })).toThrow(BusinessException);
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
