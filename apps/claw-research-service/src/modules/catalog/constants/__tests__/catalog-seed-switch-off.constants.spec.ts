import { CATALOG_SEED_ADDITIONS } from '../catalog-seed-additions.constants';
import { CATALOG_SEED_LINES } from '../catalog-seed.constants';
import {
  CATALOG_SEED_SWITCHED_OFF,
  CatalogSwitchOffReason,
} from '../catalog-seed-switched-off.constants';
import { parseCatalogSeedLines } from '../../utilities/catalog-seed-parser.utility';

const LIVE_OUTLETS = [
  'aljazeera.net',
  'kuna.net.kw',
  'diario.elmundo.sv',
  'aps.dz',
  'almanassa.net',
  'tasnimnews.com',
  'aa.com.tr',
  'nhk.or.jp',
  'pts.org.tw',
  'webtretho.com',
  'daily-mail.co.zm',
];

describe('the seed switch-off list and the country additions', () => {
  const seeded = new Set(parseCatalogSeedLines(CATALOG_SEED_LINES).map((row) => row.domain));
  const added = new Set(parseCatalogSeedLines(CATALOG_SEED_ADDITIONS).map((row) => row.domain));

  it('lists each domain once, with a known reason', () => {
    const domains = CATALOG_SEED_SWITCHED_OFF.map((entry) => entry.domain);
    expect(new Set(domains).size).toBe(domains.length);
    const reasons = new Set<string>(Object.values(CatalogSwitchOffReason));
    expect(CATALOG_SEED_SWITCHED_OFF.every((entry) => reasons.has(entry.reason))).toBe(true);
  });

  it('switches off only domains that are in the seed, and never one of the new additions', () => {
    for (const entry of CATALOG_SEED_SWITCHED_OFF) {
      expect(seeded.has(entry.domain)).toBe(true);
      expect(added.has(entry.domain)).toBe(false);
    }
  });

  it('holds 24 names with no address at two independent DNS services and 21 pages that are hijacked, parked, gambling or for sale', () => {
    const gone = CATALOG_SEED_SWITCHED_OFF.filter(
      (entry) => entry.reason === CatalogSwitchOffReason.NOT_RESOLVING,
    );
    expect(gone).toHaveLength(24);
    expect(CATALOG_SEED_SWITCHED_OFF).toHaveLength(45);
  });

  // A home resolver once failed these live outlets, and a page under construction is not a parked one.
  it('never switches off a live outlet that a home resolver or a placeholder page once made look dead', () => {
    const switchedOff = new Set(CATALOG_SEED_SWITCHED_OFF.map((entry) => entry.domain));
    for (const domain of LIVE_OUTLETS) {
      expect(switchedOff.has(domain)).toBe(false);
      expect(seeded.has(domain)).toBe(true);
    }
  });

  it('adds each new domain once, on one line only', () => {
    const lines = CATALOG_SEED_ADDITIONS.flatMap((line) => parseCatalogSeedLines([line]));
    expect(lines.length).toBe(added.size);
    expect(added.size).toBeGreaterThan(300);
  });
});
