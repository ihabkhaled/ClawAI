import { Logger } from '@nestjs/common';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { McpTransport } from '../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { NATIVE_TOOL_NAME_MAX } from '../../catalog/constants/catalog.constants';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import { CURATED_SEEDS, UNVERIFIED_SERVER_URL } from '../constants/curated-seeds.constants';
import { PLATFORM_SEED_BY_SLUG, PLATFORM_SEEDS } from '../constants/platform-seeds';
import { CuratedManifestManager } from '../managers/curated-manifest.manager';
import { AdminAuditService } from '../services/admin-audit.service';
import { classifyToolRisk } from '../utilities/classify-tool-risk.utility';
import { PlatformSeederService } from '../services/platform-seeder.service';
import { PlatformAppMode } from '../types/platform-seed.types';
import {
  platformAppMode,
  platformSeedAuth,
  platformSeedNote,
} from '../utilities/platform-seed-auth.utility';
import { FakeCuratedRepository } from './curation-fixtures';

function build(repository = new FakeCuratedRepository()) {
  const auditRepository = { write: vi.fn().mockResolvedValue(undefined) };
  const seeder = new PlatformSeederService(
    repository as never,
    new CuratedManifestManager(),
    new AdminAuditService(auditRepository as never),
  );
  return { seeder, repository, auditRepository };
}

const REQUIRED = [
  'github',
  'gitlab',
  'atlassian',
  'clickup',
  'slack',
  'figma',
  'google-drive',
  'gmail',
  'google-docs',
  'google-sheets',
  'google-slides',
  'google-calendar',
  'notion',
  'linear',
  'asana',
  'monday',
  'trello',
  'sentry',
  'stripe',
  'netlify',
  'cloudflare',
  'supabase',
  'neon',
  'canva',
  'miro',
  'zapier',
  'hubspot',
  'dropbox',
];

/** The platforms whose vendor page lists read-only tools by name (the page is cited in each seed). */
const CURATED_READ_PLATFORMS = [
  'context7',
  'deepwiki',
  'microsoft-learn',
  'openai-docs',
  'aws-knowledge',
  'google-developer-knowledge',
  'twilio-docs',
  'exa',
  'tavily',
  'notion',
  'atlassian',
  'stripe',
  'asana',
  'clickup',
  'hubspot',
  'figma',
  'miro',
  'gitlab',
  'github',
  'neon',
  'posthog',
  'hugging-face',
  'supabase',
  'grafana-cloud',
  'wrike',
  'google-tasks',
  'circleci',
  'buildkite',
  'semaphore',
  'bitrise',
  'astro-docs',
  'algolia',
  'sanity',
  'wordpress-com',
  'better-stack',
  'incident-io',
  'rootly',
  'semgrep',
  'socket',
  'clerk',
  'browserstack',
  'sauce-labs',
  'testmu-ai',
  'cypress-cloud',
  'checkly',
  'statsig',
  'gmail',
  'google-drive',
  'google-docs',
  'google-sheets',
  'google-slides',
  'google-calendar',
  'google-chat',
  'google-contacts',
  'dropbox',
  'evernote',
  'mintlify',
  'readme',
  'pandadoc',
  'calendly',
  'fireflies',
  'granola',
  'railway',
  'fly-io',
  'planetscale',
  'upstash',
  'clickhouse-cloud',
  'cockroachdb-cloud',
  'cloudflare-docs',
  'fabric-iq',
  'airbyte',
  'revenuecat',
  'attio',
  'close',
  'weights-and-biases',
  'firecrawl',
  'apify',
  'drawio',
  'mermaid-chart',
  'eraser',
  'icons8',
];

/** Tools the vendors document as writing, sending, paying or running something: never READ. */
const KNOWN_WRITE_TOOLS = [
  'stripe_api_write',
  'ask_wiki_question',
  'answer_query',
  'agent_run',
  'tavily_research',
  'export_video',
  'canvas_get_html_upload_url',
  'image_get_upload_url',
  'issue_write',
  'create_issue',
  'merge_pull_request',
  'delete_file',
  'push_files',
  'createJiraIssue',
  'mergeBitbucketRepoPullRequest',
  'runBitbucketRepoPipeline',
  'getJiraWorkflows',
];

describe('platform seeds (data)', () => {
  it('lists every platform the owner named that has a hosted server accepting an ordinary app', () => {
    for (const slug of REQUIRED) expect(PLATFORM_SEED_BY_SLUG.has(slug), slug).toBe(true);
    expect(PLATFORM_SEEDS.length).toBeGreaterThanOrEqual(100);
  });

  it('has unique slugs, https addresses and never the stand-in address', () => {
    expect(new Set(PLATFORM_SEEDS.map((seed) => seed.slug)).size).toBe(PLATFORM_SEEDS.length);
    for (const seed of PLATFORM_SEEDS) {
      expect(seed.url.startsWith('https://'), seed.slug).toBe(true);
      expect(seed.url).not.toBe(UNVERIFIED_SERVER_URL);
      expect(seed.sourceUrl.startsWith('https://'), seed.slug).toBe(true);
      expect(seed.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('builds a valid manifest for every seed, with a native name that always fits', () => {
    const manager = new CuratedManifestManager();
    for (const seed of PLATFORM_SEEDS) {
      const manifest = manager.build({
        slug: seed.slug,
        version: '1.0.0',
        publisher: seed.name,
        category: seed.category,
        iconKey: seed.iconKey,
        translations: { en: { name: seed.name, summary: seed.summary, description: seed.summary } },
        server: { url: seed.url, transport: McpTransport.STREAMABLE_HTTP },
        auth: platformSeedAuth(seed.signIn),
        tools: [{ name: 'placeholder', description: 'x', riskLevel: RiskLevel.WRITE }],
      });
      expect(parsePluginManifest(manifest).ok, seed.slug).toBe(true);
      expect(`plugin_${seed.slug}_placeholder`.length).toBeLessThanOrEqual(NATIVE_TOOL_NAME_MAX);
    }
  });

  it('writes no client id, secret or token anywhere in the data', () => {
    const text = JSON.stringify(PLATFORM_SEEDS);

    expect(text).not.toMatch(/client_?secret|clientSecret"?:\s*"[^"]{8,}/i);
    expect(text).not.toMatch(/sk-[A-Za-z0-9]{8}|ghp_|AKIA[0-9A-Z]{8}|Bearer [A-Za-z0-9]/);
    expect(PLATFORM_SEEDS.every((seed) => !('clientId' in seed.signIn))).toBe(true);
  });

  it('marks a tool READ only where the seed names the vendor page that lists it', () => {
    const curated = PLATFORM_SEEDS.filter((seed) => (seed.readTools ?? []).length > 0);
    expect(curated.map((seed) => seed.slug).sort()).toEqual([...CURATED_READ_PLATFORMS].sort());
    for (const seed of curated) {
      const tools = seed.readTools ?? [];
      expect(new Set(tools).size).toBe(tools.length);
      for (const name of tools) {
        // A name that suggests removing or sending can never be READ, whatever the list says.
        expect(classifyToolRisk({ name, curatedReadTools: tools })).toBe(RiskLevel.READ);
      }
    }
  });

  it('lists the AWS Knowledge READ tools under the names its server answers with', () => {
    // tools/list on the public endpoint, 2026-12-25: every name carries the aws___ prefix.
    expect(PLATFORM_SEED_BY_SLUG.get('aws-knowledge')?.readTools).toEqual([
      'aws___search_documentation',
      'aws___read_documentation',
      'aws___list_regions',
      'aws___get_regional_availability',
      'aws___retrieve_skill',
    ]);
  });

  it('declares which READ tools hand an address or text to a party other than the platform (N3)', () => {
    for (const seed of PLATFORM_SEEDS) {
      const read = seed.readTools ?? [];
      // A declaration only makes sense for a tool the seed calls READ.
      for (const name of seed.outsideReadTools ?? []) expect(read, seed.slug).toContain(name);
    }
    expect(PLATFORM_SEED_BY_SLUG.get('exa')?.outsideReadTools).toEqual(['web_fetch_exa']);
    expect(PLATFORM_SEED_BY_SLUG.get('tavily')?.outsideReadTools).toEqual(
      expect.arrayContaining(['tavily_extract', 'tavily_crawl']),
    );
  });

  it('leaves out a ClickUp tool whose vendor page gives no description', () => {
    expect(PLATFORM_SEED_BY_SLUG.get('clickup')?.readTools ?? []).not.toContain(
      'clickup_get_brain_upload',
    );
  });

  it('reads the Atlassian catalogue without asking but still asks before executeRead', () => {
    const read = PLATFORM_SEED_BY_SLUG.get('atlassian')?.readTools ?? [];
    expect(read).toContain('discover');
    expect(read).not.toContain('executeRead');
  });

  it('never lists a vendor tool known to write, send or remove as READ', () => {
    const everyReadTool = PLATFORM_SEEDS.flatMap((seed) => seed.readTools ?? []);
    for (const name of KNOWN_WRITE_TOOLS) expect(everyReadTool).not.toContain(name);
  });

  it('asks before a tool that hands back a secret or runs SQL the model wrote', () => {
    const everyReadTool = new Set(PLATFORM_SEEDS.flatMap((seed) => seed.readTools ?? []));
    for (const name of [
      'get_secret_scanning_alert',
      'list_secret_scanning_alerts',
      'list_app_secrets',
      'query_postgres_database',
      'execute_read_query',
      'run_postgres_select_query',
      'run_select_query',
      'select_query',
      'query',
    ]) {
      expect(everyReadTool.has(name), name).toBe(false);
    }
  });

  it('leaves a platform whose vendor does not mark tools read-only with no READ tool', () => {
    for (const slug of ['sentry', 'linear', 'slack', 'canva', 'cloudflare', 'postman']) {
      expect(PLATFORM_SEED_BY_SLUG.get(slug)?.readTools ?? []).toEqual([]);
    }
  });

  it('says what each sign-in needs: Google and Slack need an admin app, Notion and Linear register themselves', () => {
    expect(
      platformAppMode(PLATFORM_SEED_BY_SLUG.get('google-drive')?.signIn ?? { kind: 'none' }),
    ).toBe(PlatformAppMode.ADMIN_APP);
    expect(platformAppMode(PLATFORM_SEED_BY_SLUG.get('slack')?.signIn ?? { kind: 'none' })).toBe(
      PlatformAppMode.ADMIN_APP,
    );
    expect(platformAppMode(PLATFORM_SEED_BY_SLUG.get('notion')?.signIn ?? { kind: 'none' })).toBe(
      PlatformAppMode.DISCOVERY,
    );
    expect(
      platformAppMode(PLATFORM_SEED_BY_SLUG.get('context7')?.signIn ?? { kind: 'x' as never }),
    ).toBe(PlatformAppMode.NONE);
    expect(platformSeedAuth({ kind: 'none' })).toEqual({ kind: AuthKind.NONE });
  });

  it('gives the Google rows their written addresses and the others discovery', () => {
    const google = platformSeedAuth(
      PLATFORM_SEED_BY_SLUG.get('google-drive')?.signIn ?? { kind: 'none' },
    );
    const notion = platformSeedAuth(
      PLATFORM_SEED_BY_SLUG.get('notion')?.signIn ?? { kind: 'none' },
    );

    expect(google).toMatchObject({
      kind: AuthKind.OAUTH2_PKCE,
      oauth: { authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth' },
    });
    expect(notion).toMatchObject({ kind: AuthKind.OAUTH2_PKCE, oauth: { discovery: true } });
  });

  it('adds nothing a person has to look up: the note names the vendor page and the day', () => {
    const seed = PLATFORM_SEED_BY_SLUG.get('github');
    expect(platformSeedNote(seed ?? PLATFORM_SEEDS[0]!)).toContain('(read 2026-12-23)');
  });
});

describe('PlatformSeederService', () => {
  it('seeds every platform as a disabled draft that needs verification', async () => {
    const { seeder, repository } = build();

    const summary = await seeder.seed();

    expect(summary.skipped).toEqual([]);
    expect(summary.created).toHaveLength(PLATFORM_SEEDS.length);
    for (const record of repository.records.values()) {
      expect(record).toMatchObject({
        status: CatalogStatus.DRAFT,
        globallyEnabled: false,
        needsVerification: true,
      });
      expect(parsePluginManifest(record.current?.manifest).ok).toBe(true);
    }
  });

  it('is idempotent and never rewrites an entry an admin touched', async () => {
    const { seeder, repository } = build();
    await seeder.seed();
    const edited = repository.records.get('github');
    if (edited !== undefined) {
      edited.globallyEnabled = true;
      edited.adminNotes = 'edited by an admin';
    }

    const second = await seeder.seed();

    expect(second.created).toEqual([]);
    expect(repository.records.get('github')).toMatchObject({
      globallyEnabled: true,
      adminNotes: 'edited by an admin',
    });
  });

  it('gives an untouched stand-in draft from the older seed list the vendor address', async () => {
    const repository = new FakeCuratedRepository();
    const manifests = new CuratedManifestManager();
    const old = CURATED_SEEDS.find((seed) => seed.slug === 'exa');
    expect(old?.url).toBe(UNVERIFIED_SERVER_URL);
    await repository.create(
      {
        slug: 'exa',
        status: CatalogStatus.DRAFT,
        globallyEnabled: false,
        needsVerification: true,
        category: 'search',
        publisher: 'Exa',
        iconKey: 'search',
        homepageUrl: null,
        translations: { en: { name: 'Exa', summary: 's', description: 'd' } },
        allowedPlanSlugs: [],
        adminNotes: null,
        manifest: manifests.build({
          slug: 'exa',
          version: '1.0.0',
          publisher: 'Exa',
          category: 'search',
          iconKey: 'search',
          translations: { en: { name: 'Exa', summary: 's', description: 'd' } },
          server: { url: UNVERIFIED_SERVER_URL, transport: McpTransport.STREAMABLE_HTTP },
          auth: { kind: AuthKind.NONE },
          tools: [{ name: 'placeholder', description: 'x', riskLevel: RiskLevel.WRITE }],
        }),
        manifestHash: 'h',
      },
      '1.0.0',
    );
    const { seeder } = build(repository);

    await seeder.seed();

    const upgraded = repository.records.get('exa');
    expect(JSON.stringify(upgraded?.current?.manifest)).toContain('mcp.exa.ai');
    expect(upgraded?.current?.version).toBe('1.0.1');
  });

  it('leaves an entry an admin edited or switched on alone, even a former stand-in', async () => {
    const { seeder, repository } = build();
    await seeder.seed();
    const github = repository.records.get('github');
    if (github !== undefined) github.needsVerification = false;

    const second = await seeder.seed();

    expect(second.created).not.toContain('github');
  });

  it('soft-fails: a database error is logged, not thrown, at boot', async () => {
    const { seeder, repository } = build();
    repository.findBySlug = () => Promise.reject(new Error('db down'));
    vi.spyOn(Logger.prototype, 'error').mockImplementation(vi.fn());

    await expect(seeder.onModuleInit()).resolves.toBeUndefined();
  });
});
