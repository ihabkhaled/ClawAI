import { ResearchSourceType } from '../../../../generated/prisma';
import { parseCatalogSeedLines } from '../catalog-seed-parser.utility';

describe('parseCatalogSeedLines', () => {
  it('turns a line into one row per domain', () => {
    expect(parseCatalogSeedLines(['EG|ar,en|NEWS|youm7.com,masrawy.com'])).toEqual([
      {
        domain: 'youm7.com',
        sourceType: ResearchSourceType.NEWS,
        countries: ['EG'],
        languages: ['ar', 'en'],
      },
      {
        domain: 'masrawy.com',
        sourceType: ResearchSourceType.NEWS,
        countries: ['EG'],
        languages: ['ar', 'en'],
      },
    ]);
  });

  it('merges a domain on several lines: first type, union of countries and languages', () => {
    const [row, ...rest] = parseCatalogSeedLines([
      'EG|ar|NEWS|aljazeera.net',
      'QA|ar,en|OFFICIAL|aljazeera.net',
    ]);
    expect(rest).toEqual([]);
    expect(row).toEqual({
      domain: 'aljazeera.net',
      sourceType: ResearchSourceType.NEWS,
      countries: ['EG', 'QA'],
      languages: ['ar', 'en'],
    });
  });

  it('skips blank lines and comments, and normalises scheme, www and path', () => {
    const rows = parseCatalogSeedLines([
      '',
      '# note',
      'FR|fr|NEWS|https://www.lemonde.fr/politique',
    ]);
    expect(rows.map((row) => row.domain)).toEqual(['lemonde.fr']);
  });

  it.each([
    ['too few fields', 'EG|ar|NEWS'],
    ['unknown type', 'EG|ar|SHOP|a.example.com'],
    ['lower-case country', 'eg|ar|NEWS|a.example.com'],
    ['three-letter country', 'EGY|ar|NEWS|a.example.com'],
    ['bad language', 'EG|Arabic|NEWS|a.example.com'],
    ['not a domain', 'EG|ar|NEWS|localhost'],
    ['an address', 'EG|ar|NEWS|10.0.0.1'],
  ])('refuses a malformed line (%s) so a typo never reaches the database', (_name, line) => {
    expect(() => parseCatalogSeedLines([line])).toThrow();
  });
});
