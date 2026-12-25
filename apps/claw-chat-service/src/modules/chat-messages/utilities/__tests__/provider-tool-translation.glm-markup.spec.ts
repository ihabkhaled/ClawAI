import { ProviderToolDialect } from '../../../../common/enums';
import { normalizeToolCalls, translateToolCatalog } from '../provider-tool-translation.utility';

/** GLM leaks its own `<arg_key>/<arg_value>` markup into a native call (live 2026-12-24, HTTP 422). */
describe('native tool call with GLM markup', () => {
  const catalog = translateToolCatalog(
    [
      {
        schemaVersion: '2.0',
        name: 'workspace.files',
        version: '2.0.0',
        description: 'Files.',
        operations: ['list', 'search'],
        riskClasses: ['inspect'],
        targetIds: ['target:workspace'],
        inputSchema: { type: 'object', properties: {} },
      },
    ],
    ProviderToolDialect.OPENAI,
  );

  const call = (name: string, args: unknown) =>
    normalizeToolCalls(
      [{ id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      ProviderToolDialect.OPENAI,
      catalog.lookup,
    );

  const inner = { rootKey: 'workspace-1', query: 'spend' };

  it.each([
    ['closed', `search<arg_key>arguments</arg_key><arg_value>${JSON.stringify(inner)}</arg_value>`],
    ['left open', `search<arg_key>arguments</arg_key><arg_value>${JSON.stringify(inner)}`],
    [
      'with the closing tool tag',
      `search<arg_key>arguments</arg_key><arg_value>${JSON.stringify(inner)}</arg_value></tool_call>`,
    ],
  ])('splits the operation from its arguments (%s)', (_label, operation) => {
    expect(call('workspace_files', { operation })[0]).toMatchObject({
      operation: 'search',
      targetId: 'target:workspace',
      arguments: inner,
    });
  });

  it('reads the pairs when they were put in the tool name', () => {
    const name = `workspace_files<arg_key>operation</arg_key><arg_value>search</arg_value><arg_key>arguments</arg_key><arg_value>${JSON.stringify(inner)}</arg_value>`;

    expect(call(name, {})[0]).toMatchObject({ operation: 'search', arguments: inner });
  });

  it.each([
    'search<arg_key>arguments</arg_key><arg_value>{"rootKey":"workspace-1","query":"spe',
    'search<arg_key>arguments</arg_key>',
    'delete<arg_key>arguments</arg_key><arg_value>{}</arg_value>',
  ])('asks again rather than guessing: %s', (operation) => {
    expect(() => call('workspace_files', { operation })).toThrow(
      expect.objectContaining({ code: 'MODEL_TOOL_ARGUMENT_INVALID' }),
    );
  });

  it('leaves a file body that merely mentions the markup alone', () => {
    const body = { operation: 'search', arguments: { query: '<arg_key>x</arg_key>' } };

    expect(call('workspace_files', body)[0]?.arguments).toEqual(body.arguments);
  });
});
