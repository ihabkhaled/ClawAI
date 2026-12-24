import { AuthKind } from '../../../../common/enums/auth-kind.enum';
import { McpTransport } from '../../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../../common/enums/runtime-kind.enum';
import { ToolPermission } from '../../../../common/enums/tool-permission.enum';
import { type PluginManifest } from '../../../catalog/schemas/plugin-manifest.schema';
import { MCP_REMOTE_INPUT } from '../../../runtime/__tests__/runtime-fixtures';
import { type InstallToolRecord } from '../../../runtime/types/target-record.types';
import { offerableTools } from '../offerable-tools.utility';

const SCHEMA = { type: 'object', properties: {}, additionalProperties: false };
const tool = (name: string, riskLevel: RiskLevel) => ({
  name,
  title: name,
  description: `${name}.`,
  inputSchema: SCHEMA,
  riskLevel,
  scopes: [],
});

function manifest(tools: ReturnType<typeof tool>[]): PluginManifest {
  return {
    ...MCP_REMOTE_INPUT,
    runtime: {
      kind: RuntimeKind.MCP_REMOTE,
      server: {
        url: 'https://mcp.vendor.example.com/mcp',
        transport: McpTransport.STREAMABLE_HTTP,
      },
    },
    auth: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization' },
    tools,
  } as unknown as PluginManifest;
}

const listed = (name: string, riskLevel = RiskLevel.WRITE): InstallToolRecord => ({
  name,
  localName: name,
  title: name,
  description: `${name}.`,
  inputSchema: SCHEMA,
  riskLevel,
});

const never = (toolName: string) => ({ toolName, risk: null, permission: ToolPermission.NEVER });

describe('offerableTools', () => {
  it("offers the manifest's own tools when it declares real ones", () => {
    const out = offerableTools({
      manifest: manifest([tool('search', RiskLevel.READ), tool('create', RiskLevel.WRITE)]),
      installTools: [listed('ignored')],
      permissions: [],
      disabledTools: [],
    });
    expect(out.map((entry) => entry.name)).toEqual(['search', 'create']);
  });

  it('offers this user listed tools, never the placeholder, when the manifest has only the placeholder', () => {
    const out = offerableTools({
      manifest: manifest([tool('placeholder', RiskLevel.WRITE)]),
      installTools: [listed('list_pages'), listed('create_page')],
      permissions: [],
      disabledTools: ['placeholder'],
    });
    expect(out.map((entry) => entry.name)).toEqual(['list_pages', 'create_page']);
  });

  it('offers nothing for a placeholder-only manifest before the tools were listed', () => {
    expect(
      offerableTools({
        manifest: manifest([tool('placeholder', RiskLevel.WRITE)]),
        installTools: [],
        permissions: undefined,
        disabledTools: [],
      }),
    ).toEqual([]);
  });

  it('drops a tool the user set to NEVER, from the manifest and from the listed tools alike', () => {
    const fromManifest = offerableTools({
      manifest: manifest([tool('search', RiskLevel.READ), tool('create', RiskLevel.WRITE)]),
      installTools: [],
      permissions: [never('create')],
      disabledTools: [],
    });
    expect(fromManifest.map((entry) => entry.name)).toEqual(['search']);
    const fromListed = offerableTools({
      manifest: manifest([tool('placeholder', RiskLevel.WRITE)]),
      installTools: [listed('list_pages'), listed('create_page')],
      permissions: [never('create_page')],
      disabledTools: [],
    });
    expect(fromListed.map((entry) => entry.name)).toEqual(['list_pages']);
  });

  it('drops every tool of a risk class set to NEVER, and a tool an admin disabled', () => {
    const out = offerableTools({
      manifest: manifest([
        tool('search', RiskLevel.READ),
        tool('create', RiskLevel.WRITE),
        tool('old', RiskLevel.READ),
      ]),
      installTools: [],
      permissions: [{ toolName: null, risk: RiskLevel.WRITE, permission: ToolPermission.NEVER }],
      disabledTools: ['old'],
    });
    expect(out.map((entry) => entry.name)).toEqual(['search']);
  });

  it('skips a listed tool whose stored schema is not an object', () => {
    const out = offerableTools({
      manifest: manifest([tool('placeholder', RiskLevel.WRITE)]),
      installTools: [{ ...listed('broken'), inputSchema: 'nope' }, listed('fine')],
      permissions: [],
      disabledTools: [],
    });
    expect(out.map((entry) => entry.name)).toEqual(['fine']);
  });
});
