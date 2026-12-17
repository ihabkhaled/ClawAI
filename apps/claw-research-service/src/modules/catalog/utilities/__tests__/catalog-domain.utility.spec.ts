import { catalogHomeUrl, hostIsOnDomain, normalizeCatalogDomain } from '../catalog-domain.utility';

describe('catalog domain helpers', () => {
  it.each([
    ['BBC.com', 'bbc.com'],
    ['https://www.bbc.co.uk/news?x=1#y', 'bbc.co.uk'],
    ['news.example.org:8443/path', 'news.example.org'],
  ])('normalises %s', (input, expected) => {
    expect(normalizeCatalogDomain(input)).toBe(expected);
  });

  it.each([
    '',
    'localhost',
    '127.0.0.1',
    'a b.com',
    `${'x'.repeat(300)}.com`,
    'http://',
    'internal',
  ])('refuses %j', (input) => {
    expect(normalizeCatalogDomain(input)).toBeNull();
  });

  it('builds a home URL and tests a host against a domain on a label boundary', () => {
    expect(catalogHomeUrl('bbc.com')).toBe('https://bbc.com/');
    expect(hostIsOnDomain('a.bbc.com', 'bbc.com')).toBe(true);
    expect(hostIsOnDomain('notbbc.com', 'bbc.com')).toBe(false);
  });
});
