import { CATALOG_SEED_LINES } from '../catalog-seed.constants';
import { parseCatalogSeedLines } from '../../utilities/catalog-seed-parser.utility';

const UN_MEMBERS =
  'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VE VN YE ZM ZW'.split(
    ' ',
  );

describe('the committed catalogue seed', () => {
  const rows = parseCatalogSeedLines(CATALOG_SEED_LINES);

  it('parses completely: every line, domain, type, country and language is valid', () => {
    expect(rows.length).toBeGreaterThan(3000);
  });

  it('has one row per domain', () => {
    expect(new Set(rows.map((row) => row.domain)).size).toBe(rows.length);
  });

  it('covers every UN member state with at least one domain, plus the worldwide row set', () => {
    const covered = new Set(rows.flatMap((row) => row.countries));
    expect(UN_MEMBERS.filter((code) => !covered.has(code))).toEqual([]);
    expect(covered.has('ZZ')).toBe(true);
  });

  it('gives a site that serves several countries several country codes', () => {
    expect(rows.some((row) => row.countries.length > 1)).toBe(true);
  });

  it('carries no secret-shaped or private-address domain', () => {
    expect(rows.every((row) => /^[a-z0-9.-]+$/u.test(row.domain) && row.domain.includes('.'))).toBe(
      true,
    );
    expect(rows.some((row) => /^\d+\.\d+\.\d+\.\d+$/u.test(row.domain))).toBe(false);
  });

  it('has at least 100 world platform rows (social, forum, blog, video, reference and other, not news)', () => {
    const news = new Set(['NEWS', 'AGENCY', 'OFFICIAL', 'ACADEMIC']);
    const platforms = rows.filter(
      (row) => row.countries.includes('ZZ') && !news.has(row.sourceType),
    );
    expect(platforms.length).toBeGreaterThanOrEqual(100);
  });

  it('lists no gambling, adult, malware or extremist-looking domain name', () => {
    const banned =
      /(^|[^a-z])(casino|betting|gambling|poker|porn|xxx|escort|torrent|viagra|hentai|nude|jihad)([^a-z]|$)/u;
    expect(rows.filter((row) => banned.test(row.domain)).map((row) => row.domain)).toEqual([]);
  });

  it('keeps every country at 70 domains or fewer (a thin country stays thin, a thick one is capped)', () => {
    const count = new Map<string, number>();
    for (const row of rows) {
      for (const code of row.countries) {
        count.set(code, (count.get(code) ?? 0) + 1);
      }
    }
    const regional = new Set(['ZZ', 'XA', 'XE', 'XF', 'XM', 'XS', 'XO']);
    const over = [...count].filter(([code, total]) => !regional.has(code) && total > 70);
    expect(over).toEqual([]);
  });
});
