import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PLATFORM_SEED } from '../../../platforms/constants/platform-seed.constants';
import { PLATFORM_READ_MODE_OF } from '../../../vendor-read/constants/vendor-read.constants';
import {
  PlatformReadKind,
  PlatformReadMode,
} from '../../../vendor-read/enums/platform-read-kind.enum';
import { KEYWORD_READ_KINDS } from '../../../vendor-read/utilities/vendor-input-for.utility';
import { SEEDED_PROVIDER_TEMPLATES } from '../search-provider-template.seed';

/** The published table of what each route can really do must match the routes we ship. */
const doc = readFileSync(
  resolve(import.meta.dirname, '../../../../../../../context/deep-research-coverage.md'),
  'utf8',
);
const start = doc.indexOf('## How each shipped route reaches a source');
const section = doc.slice(start, doc.indexOf('\n## ', start + 1));
const rows = new Map(
  section
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('| `'))
    .map((line) => {
      const [slug = '', access = '', takes = '', , usedByJob = ''] = line
        .split('|')
        .slice(1)
        .map((cell) => cell.trim());
      return [slug.replaceAll('`', ''), { access, takes, usedByJob }] as const;
    }),
);

function takesOf(kind: PlatformReadKind): string {
  if (PLATFORM_READ_MODE_OF[kind] === PlatformReadMode.LINK) {
    return 'a link';
  }
  if (!KEYWORD_READ_KINDS.has(kind)) {
    return 'a handle';
  }
  return kind === PlatformReadKind.INSTAGRAM_HASHTAG ? 'a hashtag' : 'search words';
}

describe('the source access matrix', () => {
  it('has one row per shipped route and none for a route that does not exist', () => {
    expect(new Set(rows.keys())).toEqual(
      new Set(SEEDED_PROVIDER_TEMPLATES.map((seed) => seed.slug)),
    );
  });

  it.each(SEEDED_PROVIDER_TEMPLATES.map((seed) => [seed.slug, seed] as const))(
    '%s says what the route really takes',
    (slug, seed) => {
      const row = rows.get(slug);
      if (seed.purpose !== 'PLATFORM_READ') {
        expect(row).toMatchObject({ access: 'web search API', takes: 'search words' });
        return;
      }
      const read = seed.config.publicConfig['read'] as { what: PlatformReadKind };
      const takes = takesOf(read.what);
      expect(row).toMatchObject({ access: 'paid vendor read', takes });
      expect(row?.usedByJob.startsWith('no')).toBe(takes === 'a handle');
    },
  );

  it('counts the platform registry as it is seeded', () => {
    const count = (method: string): number =>
      PLATFORM_SEED.filter((seed) => seed.accessMethod === method).length;
    expect(section).toContain(`${String(count('OFFICIAL_API'))} official public APIs`);
    expect(section).toContain(`${String(count('SITE_SEARCH'))} site searches`);
  });
});
