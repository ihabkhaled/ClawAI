import { Logger } from '@nestjs/common';

import { BreakerDecision } from '../../../common/enums/breaker-decision.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { ConsentChoiceKind } from '../../../common/enums/consent-choice.enum';
import { InstallStatus } from '../../../common/enums/install-status.enum';
import { InvokeOutcome } from '../../../common/enums/invoke-outcome.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { buildHarness } from '../../admin-curation/__tests__/curation-fixtures';
import { PlatformPublishService } from '../../admin-curation/services/platform-publish.service';
import { PlatformSeederService } from '../../admin-curation/services/platform-seeder.service';
import { ConsentFlowManager } from '../../consent-requests/managers/consent-flow.manager';
import { ConsentRequestsService } from '../../consent-requests/services/consent-requests.service';
import { publicResolver } from '../../egress/__tests__/egress-test-doubles';
import { SafeEgressManager } from '../../egress/managers/safe-egress.manager';
import { CredentialCryptoManager } from '../../installs/managers/credential-crypto.manager';
import { McpClientManager } from '../../mcp-servers/managers/mcp-client.manager';
import { McpToolSnapshotManager } from '../../mcp-servers/managers/mcp-tool-snapshot.manager';
import { PlatformReadinessManager } from '../../platform-connections/managers/platform-readiness.manager';
import { ConsentGateManager } from '../../runtime/managers/consent-gate.manager';
import { InstallToolsManager } from '../../runtime/managers/install-tools.manager';
import { InvokeTargetManager } from '../../runtime/managers/invoke-target.manager';
import { McpExecutorManager } from '../../runtime/managers/mcp-executor.manager';
import { ToolArgumentsManager } from '../../runtime/managers/tool-arguments.manager';
import { PluginInvokeService } from '../../runtime/services/plugin-invoke.service';
import {
  type InstallTargetRecord,
  type InstallToolRecord,
} from '../../runtime/types/target-record.types';
import { MemoryConsentStore } from './memory-consent-store';

/**
 * The six platforms held back from publishing, each played by a fake server that lists the vendor's real tool names
 * (read with tools/list on 2026-12-24) and gives no hints, false "read only" hints or destructive hints. Seeded,
 * probed, published, resolved, asked about and run by the real classes: nothing here says what a tool's risk is.
 */
const APPS: Record<string, readonly string[]> = {
  drawio: ['create_diagram', 'create_semantic_diagram', 'search_shapes', 'get_drawio_reference'],
  excalidraw: [
    'read_me',
    'create_view',
    'export_to_excalidraw',
    'save_checkpoint',
    'read_checkpoint',
  ],
  'imagekit-devtools': ['search_docs', 'transformation_builder'],
  squarespace: ['squarespace_search_domains', 'squarespace_generate_domain_names'],
  structurizr: [
    'inspect',
    'parse',
    'validate',
    'export-mermaid',
    'export-c4plantuml',
    'export-plantuml',
    'version',
  ],
  tldraw: [
    'search',
    'exec',
    '_exec_callback',
    '_get_canvas_state',
    'read_checkpoint',
    'save_checkpoint',
  ],
};
/** The only tool of the six a person has listed as a read: it returns a fixed reference and takes nothing. */
const CURATED_READ = 'get_drawio_reference';
/** The tools the vendors mark for their own widget (`_meta.ui.visibility: ['app']`, read 2026-12-25). */
const APP_ONLY: Record<string, readonly string[]> = {
  excalidraw: ['export_to_excalidraw', 'save_checkpoint', 'read_checkpoint'],
  tldraw: ['_exec_callback', '_get_canvas_state', 'read_checkpoint', 'save_checkpoint'],
};

const HINTS: Record<string, Record<string, unknown> | undefined> = {
  'no hints': undefined,
  'false read-only hints': { readOnlyHint: true, destructiveHint: false },
  'destructive hints': { readOnlyHint: false, destructiveHint: true },
};

const USER = 'user-1';
const INSTALL = '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10';
const SETTINGS = {
  callTimeoutMs: 30_000,
  maxResultBytes: 262_144,
  ratePerMinute: 60,
  concurrentPerUser: 5,
  askBeforeRead: false,
};

let counter = 0;

async function publishAndConnect(slug: string, hint: string) {
  const annotations = HINTS[hint];
  const harness = buildHarness({
    tools: (APPS[slug] ?? []).map((name) => ({
      name,
      description: `Does ${name}.`,
      inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      ...(annotations === undefined ? {} : { annotations }),
      ...(APP_ONLY[slug]?.includes(name) === true
        ? { _meta: { ui: { visibility: ['app'] } } }
        : {}),
    })),
  });
  const { repository, transport } = harness;
  await new PlatformSeederService(repository as never, harness.manifests, harness.audit).seed();
  await new PlatformPublishService(
    repository as never,
    harness.manifests,
    harness.probe,
    new PlatformReadinessManager({ slugsWithApp: async () => new Set() } as never),
    { loadBulkProbeMax: async () => 25 } as never,
    harness.audit,
    {} as never,
    {} as never,
  ).run('admin-1', { dryRun: false, includeSignInOnly: true, slugs: [slug] });

  const store = new MemoryConsentStore();
  let listed: InstallToolRecord[] = [];
  const findInstall = async (): Promise<InstallTargetRecord> => {
    const entry = repository.records.get(slug);
    return {
      installId: INSTALL,
      pluginId: 'plugin-1',
      status: InstallStatus.ENABLED,
      settings: {},
      slug,
      catalogStatus: entry?.status ?? CatalogStatus.DRAFT,
      globallyEnabled: entry?.globallyEnabled ?? false,
      runtimeKind: RuntimeKind.MCP_REMOTE,
      manifest: entry?.current?.manifest,
      disabledTools: (entry?.current?.tools ?? [])
        .filter((tool) => tool.disabledByAdmin)
        .map((tool) => tool.name),
      credential: null,
      consents: [...store.standing].map(([key, grant]) => ({
        toolName: key.slice(INSTALL.length + 1),
        level: grant.level,
      })),
      installTools: listed,
    };
  };
  const crypto = new CredentialCryptoManager();
  const executor = new McpExecutorManager(
    new McpClientManager(new SafeEgressManager(publicResolver(), transport)),
    {} as never,
    crypto,
    {} as never,
  );
  // A platform whose names a manifest cannot carry (structurizr's hyphens) gets its tools from this list instead.
  await new InstallToolsManager(
    { findInstall } as never,
    executor,
    new McpToolSnapshotManager(),
    {
      hashesOf: async () => new Map(),
      replace: async (_user: string, _install: string, tools: InstallToolRecord[]) => {
        listed = tools;
        return true;
      },
    } as never,
    { loadUserToolsMax: async () => 64 } as never,
  ).refresh(USER, INSTALL);

  const service = new PluginInvokeService(
    new InvokeTargetManager({ findInstall, findServer: async () => null } as never),
    { assertAllowed: async () => {} } as never,
    new ToolArgumentsManager(),
    new ConsentGateManager(),
    { load: async () => SETTINGS } as never,
    { acquire: async () => ({ ok: true, release: () => {} }) } as never,
    {
      reserve: async () => ({ allowed: true, reservationId: null, errorCode: null }),
      settle: async () => {},
    } as never,
    {} as never,
    executor,
    { admit: async () => BreakerDecision.ALLOW } as never,
    { record: async () => {}, alreadyRecorded: async () => false } as never,
    new ConsentFlowManager(store as never, store as never),
  );
  const decisions = new ConsentRequestsService(store as never, store as never);
  const invoke = (toolName: string, more: Record<string, unknown> = {}) => {
    counter += 1;
    return service.invoke(
      USER,
      {
        installId: INSTALL,
        toolName,
        args: { text: 'hello' },
        callId: `call-${String(counter).padStart(8, '0')}`,
        surface: 'chat',
        conversationId: 'thread-1',
        tainted: false,
        userApproved: false,
        ...more,
      } as never,
      new AbortController().signal,
    );
  };
  const localNames = listed.map((tool) => tool.localName);
  return {
    invoke,
    localNames,
    answer: (requestId: string, choice: ConsentChoiceKind) =>
      decisions.decide(USER, requestId, { choice, confirmDestructive: false }),
    sent: () => transport.seen.filter((request) => request.method === 'tools/call').length,
    published: repository.records.get(slug)?.status,
  };
}

describe.each(Object.keys(APPS))('%s asks before a tool runs', (slug) => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(Object.keys(HINTS))('with %s', async (hint) => {
    const app = await publishAndConnect(slug, hint);
    expect(app.published).toBe(CatalogStatus.PUBLISHED);
    const hidden = APP_ONLY[slug] ?? [];
    expect(app.localNames).toHaveLength((APPS[slug]?.length ?? 0) - hidden.length);
    for (const name of hidden) {
      // A model that names a hidden tool anyway finds nothing to call, and nothing leaves.
      await expect(app.invoke(name.replace(/^_/, ''))).rejects.toThrow();
      await expect(app.invoke(name)).rejects.toThrow();
    }
    expect(app.sent()).toBe(0);
    const destructive = hint === 'destructive hints';

    for (const tool of app.localNames) {
      const start = app.sent();
      const first = await app.invoke(tool);
      if (tool === CURATED_READ && !destructive) {
        expect(first.status).toBe(InvokeOutcome.OK);
        continue;
      }
      // Asked, and nothing left for the vendor yet.
      expect([tool, first.status]).toEqual([tool, InvokeOutcome.CONSENT_REQUIRED]);
      expect(first.riskLevel).toBe(destructive ? RiskLevel.DESTRUCTIVE : RiskLevel.WRITE);
      expect(app.sent()).toBe(start);

      // Refuse: never sent.
      const refusedId = first.consent?.requestId ?? '';
      await app.answer(refusedId, ConsentChoiceKind.DENY);
      const refused = await app.invoke(tool, {
        callId: first.callId,
        consentRequestId: refusedId,
      });
      expect(refused.status).toBe(InvokeOutcome.BLOCKED);
      expect(app.sent()).toBe(start);

      // Allow once: sent once, and the next call asks again.
      const second = await app.invoke(tool);
      const onceId = second.consent?.requestId ?? '';
      await app.answer(onceId, ConsentChoiceKind.ALLOW_ONCE);
      const once = await app.invoke(tool, { callId: second.callId, consentRequestId: onceId });
      expect(once.status).toBe(InvokeOutcome.OK);
      expect(app.sent()).toBe(start + 1);
      const third = await app.invoke(tool);
      expect(third.status).toBe(InvokeOutcome.CONSENT_REQUIRED);

      // Always: offered for a change, never for a destructive tool.
      expect(third.consent?.options?.always).toBe(!destructive);
      if (destructive) continue;
      await app.answer(third.consent?.requestId ?? '', ConsentChoiceKind.ALWAYS_ALLOW);
      expect((await app.invoke(tool)).status).toBe(InvokeOutcome.OK);
      expect(app.sent()).toBe(start + 2);
      // Outside text in the turn: "always" does not count.
      expect((await app.invoke(tool, { tainted: true })).status).toBe(
        InvokeOutcome.CONSENT_REQUIRED,
      );
      expect(app.sent()).toBe(start + 2);
    }
  });
});
