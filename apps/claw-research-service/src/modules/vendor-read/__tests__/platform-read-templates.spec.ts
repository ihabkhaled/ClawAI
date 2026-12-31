import {
  PLATFORM_READ_ROW_SEEDS,
  PLATFORM_READ_TEMPLATE_SEEDS,
} from '../templates/platform-read-templates';
import { PLATFORM_READ_MODE_OF } from '../constants/vendor-read.constants';
import { extractVendorItems } from '../utilities/vendor-items.utility';
import { toVendorRow, vendorReadConfigError } from '../utilities/vendor-row.utility';
import { ACTOR_REPLIES, SERPENT_REPLIES } from './fixtures/vendor-replies.fixture';

const LIMITS = { textMaxChars: 20_000 };

describe('the vendor read templates', () => {
  it('have unique slugs and one OFF, key-less row each', () => {
    const slugs = PLATFORM_READ_TEMPLATE_SEEDS.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(PLATFORM_READ_ROW_SEEDS).toHaveLength(slugs.length);
    for (const row of PLATFORM_READ_ROW_SEEDS) {
      expect(row.defaultOn).toBe(false);
      expect(slugs).toContain(row.templateSlug);
    }
  });

  it.each(PLATFORM_READ_TEMPLATE_SEEDS.map((t) => [t.slug, t] as const))(
    '%s is job-only public content that passes the save check',
    (_slug, template) => {
      expect(template.deepResearchOnly).toBe(true);
      expect(template.purpose).toBe('PLATFORM_READ');
      expect(vendorReadConfigError(template.kind, template.config.publicConfig)).toBeNull();
      const row = toVendorRow({
        id: template.slug,
        name: template.label,
        kind: template.kind,
        publicConfig: template.config.publicConfig,
        costMicroUsdPerCall: template.costMicroUsdPerCall,
      });
      expect(row).not.toBeNull();
      expect(row?.platform).toBe(template.platform);
      expect(row?.mode).toBe(PLATFORM_READ_MODE_OF[row?.what ?? 'PAGE_READER']);
    },
  );

  it.each(PLATFORM_READ_TEMPLATE_SEEDS.map((t) => [t.slug, t] as const))(
    '%s reads its recorded reply into items with a link or text',
    (slug, template) => {
      const reply = ACTOR_REPLIES[slug] ?? SERPENT_REPLIES[slug];
      expect(reply).toBeDefined();
      const row = toVendorRow({
        id: slug,
        name: slug,
        kind: template.kind,
        publicConfig: template.config.publicConfig,
        costMicroUsdPerCall: template.costMicroUsdPerCall,
      });
      const items = extractVendorItems(
        reply,
        row?.spec ?? { itemsPath: '', fields: {}, maxItems: 1 },
        LIMITS,
      );
      expect(items?.length).toBeGreaterThan(0);
      for (const item of items ?? []) {
        expect(item.url !== undefined || item.text !== undefined).toBe(true);
      }
    },
  );

  it.each(PLATFORM_READ_TEMPLATE_SEEDS.map((t) => [t.slug, t] as const))(
    '%s reads a 200 that carries an error as a failure, and an empty list as nothing found',
    (slug, template) => {
      const spec = toVendorRow({
        id: slug,
        name: slug,
        kind: template.kind,
        publicConfig: template.config.publicConfig,
        costMicroUsdPerCall: template.costMicroUsdPerCall,
      })?.spec ?? { itemsPath: '', fields: {}, maxItems: 1 };

      expect(extractVendorItems({ success: false, error: 'blocked' }, spec, LIMITS)).toBeNull();
      expect(extractVendorItems({ error: { type: 'forbidden' } }, spec, LIMITS)).toBeNull();
      const empty = spec.itemsPath
        .split('.')
        .filter((part) => part !== '')
        .reduceRight<unknown>((inner, part) => ({ [part]: inner }), []);
      expect(extractVendorItems(empty, spec, LIMITS)).toEqual([]);
    },
  );

  it('carry no secret-shaped fake and no real key shape', () => {
    const text =
      JSON.stringify(PLATFORM_READ_TEMPLATE_SEEDS) +
      JSON.stringify(ACTOR_REPLIES) +
      JSON.stringify(SERPENT_REPLIES);
    expect(text).not.toMatch(/apify_api_|sk-[A-Za-z0-9]{16}|ghp_|AKIA/u);
  });

  it('send TikTok and Reddit through Serpent only', () => {
    const apify = PLATFORM_READ_TEMPLATE_SEEDS.filter((t) => t.vendor === 'apify').map(
      (t) => t.platform,
    );
    expect(apify).not.toContain('TIKTOK');
    expect(apify).not.toContain('REDDIT');
  });
});
