import { describe, expect, it, vi } from 'vitest';

import { AuthKind } from '../../../../common/enums/auth-kind.enum';
import { InvokeErrorCode } from '../../../../common/enums/invoke-error-code.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { McpToolSnapshotManager } from '../../../mcp-servers/managers/mcp-tool-snapshot.manager';
import { INSTALL, MCP_REMOTE_INPUT, USER } from '../../__tests__/runtime-fixtures';
import { InstallToolsManager } from '../install-tools.manager';

const SCHEMA = { type: 'object', properties: {}, additionalProperties: false };
const raw = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  description: `Does ${name}.`,
  inputSchema: SCHEMA,
  ...extra,
});

function build(options: {
  owner?: string;
  discovery?: unknown | null | Error;
  auth?: Record<string, unknown>;
  before?: Map<string, string>;
  max?: number;
}) {
  const install = {
    installId: INSTALL,
    slug: 'vendor-mcp',
    manifest: { ...MCP_REMOTE_INPUT, auth: options.auth ?? MCP_REMOTE_INPUT.auth },
    credential: { kind: AuthKind.API_KEY, headerName: 'X-API-Key', ciphertext: 'sealed' },
  };
  const targets = {
    findInstall: vi.fn(async (userId: string) =>
      userId === (options.owner ?? USER) ? install : null,
    ),
  };
  const executor = {
    discoverFor: vi.fn(async () => {
      if (options.discovery instanceof Error) throw options.discovery;
      return options.discovery === undefined ? null : options.discovery;
    }),
  };
  const repository = {
    hashesOf: vi.fn(async () => options.before ?? new Map<string, string>()),
    replace: vi.fn(async () => true),
  };
  const settings = { loadUserToolsMax: vi.fn(async () => options.max ?? 64) };
  const manager = new InstallToolsManager(
    targets as never,
    executor as never,
    new McpToolSnapshotManager(),
    repository as never,
    settings as never,
  );
  return { manager, repository, executor };
}

const found = (tools: unknown[]) => ({
  protocolVersion: '2025-03-26',
  serverInfo: null,
  rawTools: tools,
  moreAvailable: false,
});

describe('InstallToolsManager.refresh', () => {
  it('stores the tools this user\u2019s connection listed, risk by name, for that install only', async () => {
    const { manager, repository } = build({
      discovery: found([raw('list_items'), raw('delete_item'), raw('send_mail')]),
    });
    const outcome = await manager.refresh(USER, INSTALL);
    expect(outcome).toMatchObject({ kind: 'STORED', stored: 3 });
    const call = repository.replace.mock.calls[0] as unknown as [
      string,
      string,
      Array<{ name: string; riskLevel: RiskLevel }>,
      string[],
    ];
    expect(call[0]).toBe(USER);
    expect(call[1]).toBe(INSTALL);
    expect(Object.fromEntries(call[2].map((tool) => [tool.name, tool.riskLevel]))).toEqual({
      list_items: RiskLevel.WRITE,
      delete_item: RiskLevel.DESTRUCTIVE,
      send_mail: RiskLevel.WRITE,
    });
  });

  it('never lowers a risk because the server says the tool only reads', async () => {
    const { manager, repository } = build({
      discovery: found([raw('delete_item', { annotations: { readOnlyHint: true } })]),
    });
    await manager.refresh(USER, INSTALL);
    const tools = (
      repository.replace.mock.calls[0] as unknown as [
        string,
        string,
        Array<{ riskLevel: RiskLevel }>,
      ]
    )[2];
    expect(tools[0]?.riskLevel).toBe(RiskLevel.DESTRUCTIVE);
  });

  it('takes away the grants of a tool that is gone or changed, and keeps the rest', async () => {
    const snapshot = new McpToolSnapshotManager().build([raw('same')]);
    const sameHash = snapshot.tools[0]?.schemaHash ?? '';
    const { manager, repository } = build({
      discovery: found([raw('same'), raw('changed', { description: 'now different' })]),
      before: new Map([
        ['same', sameHash],
        ['changed', 'old-hash'],
        ['gone', 'whatever'],
      ]),
    });
    const outcome = await manager.refresh(USER, INSTALL);
    const revoked = (
      repository.replace.mock.calls[0] as unknown as [string, string, unknown, string[]]
    )[3];
    expect([...revoked].sort()).toEqual(['changed', 'gone']);
    expect(outcome).toMatchObject({ kind: 'STORED', revoked: 2 });
  });

  it('keeps a vendor tool with capitals, a hyphen or a long name: stored by local name, wire name kept', async () => {
    const long = `list_${'very_long_segment_'.repeat(4)}items`;
    const { manager, repository } = build({
      discovery: found([raw('getJiraIssue'), raw('notion-search'), raw(long), raw('plain_name')]),
    });
    const outcome = await manager.refresh(USER, INSTALL);
    expect(outcome).toMatchObject({ kind: 'STORED', stored: 4, skipped: 0 });
    const tools = (
      repository.replace.mock.calls[0] as unknown as [
        string,
        string,
        Array<{ name: string; localName: string; title: string }>,
      ]
    )[2];
    const byRemote = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    expect(byRemote['getJiraIssue']?.localName).toBe('getjiraissue');
    expect(byRemote['notion-search']?.localName).toBe('notion_search');
    expect(byRemote[long]?.localName.length).toBeLessThanOrEqual(40);
    // What the user and a model see is the local name; the vendor's own name is only for the wire.
    expect(tools.every((tool) => tool.title === tool.localName)).toBe(true);
    expect(tools.every((tool) => /^[a-z0-9_]{1,40}$/.test(tool.localName))).toBe(true);
  });

  it('keeps one of two vendor names that fold to the same local name, and says so', async () => {
    const { manager, repository } = build({
      discovery: found([raw('Get-Issue'), raw('get_issue'), raw('other')]),
    });
    const outcome = await manager.refresh(USER, INSTALL);
    expect(outcome).toMatchObject({ kind: 'STORED', stored: 2, skipped: 1 });
    const tools = (
      repository.replace.mock.calls[0] as unknown as [string, string, Array<{ localName: string }>]
    )[2];
    expect(new Set(tools.map((tool) => tool.localName)).size).toBe(tools.length);
  });

  it('a tool that now carries another vendor name under the same local name counts as changed', async () => {
    const before = new McpToolSnapshotManager().build([raw('Get-Issue')]);
    const { manager, repository } = build({
      discovery: found([raw('get_issue')]),
      before: new Map([['get_issue', before.tools[0]?.schemaHash ?? '']]),
    });
    const outcome = await manager.refresh(USER, INSTALL);
    expect(outcome).toMatchObject({ kind: 'STORED', revoked: 1 });
    expect(
      (repository.replace.mock.calls[0] as unknown as [string, string, unknown, string[]])[3],
    ).toEqual(['get_issue']);
  });

  it('says "connected, no usable tools" when every listed tool had to be left out', async () => {
    const { manager } = build({
      discovery: found([{ name: 'bad name with spaces', description: 'x', inputSchema: SCHEMA }]),
    });
    expect(await manager.refresh(USER, INSTALL)).toEqual({
      kind: 'NO_USABLE_TOOLS',
      skipped: 1,
    });
  });

  it('caps the stored tools at the admin setting', async () => {
    const { manager, repository } = build({
      discovery: found([raw('a_one'), raw('a_two'), raw('a_three')]),
      max: 2,
    });
    const outcome = await manager.refresh(USER, INSTALL);
    expect(outcome).toMatchObject({ kind: 'STORED', stored: 2 });
    expect(
      (repository.replace.mock.calls[0] as unknown as [string, string, unknown[]])[2],
    ).toHaveLength(2);
  });

  it('says not signed in when there is no credential to ask with', async () => {
    const { manager, repository } = build({ discovery: undefined });
    expect(await manager.refresh(USER, INSTALL)).toEqual({ kind: 'NOT_SIGNED_IN' });
    expect(repository.replace).not.toHaveBeenCalled();
  });

  it('says unavailable, and stores nothing, when the server is down', async () => {
    const { manager, repository } = build({
      discovery: new Error('connect ECONNREFUSED 10.0.0.1'),
    });
    expect(await manager.refresh(USER, INSTALL)).toEqual({ kind: 'UNAVAILABLE' });
    expect(repository.replace).not.toHaveBeenCalled();
  });

  it('answers 404 for another user\u2019s install and reads nothing', async () => {
    const { manager, executor } = build({ discovery: found([raw('x_tool')]) });
    const failure = await manager.refresh('someone-else', INSTALL).catch((error: unknown) => error);
    expect((failure as { getResponse: () => { errorCode: string } }).getResponse().errorCode).toBe(
      InvokeErrorCode.TARGET_NOT_FOUND,
    );
    expect(executor.discoverFor).not.toHaveBeenCalled();
  });
});
