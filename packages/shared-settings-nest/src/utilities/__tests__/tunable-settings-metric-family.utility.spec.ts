import { renderMetricFamily } from '../tunable-settings-metric-family.utility';

describe('renderMetricFamily', () => {
  it('writes HELP, TYPE and one line per sample', () => {
    expect(
      renderMetricFamily('x_total', 'counter', 'Help text.', [
        { value: 3 },
        { labels: { key: 'a.b', danger: 'none' }, value: 0 },
      ]),
    ).toEqual([
      '# HELP x_total Help text.',
      '# TYPE x_total counter',
      'x_total 3',
      'x_total{key="a.b",danger="none"} 0',
    ]);
  });

  it('escapes a label value so a sample line cannot be broken out of', () => {
    const [, , line] = renderMetricFamily('x', 'gauge', 'h', [
      { labels: { key: 'a"b\\c\nd' }, value: 1 },
    ]);
    expect(line).toBe('x{key="a\\"b\\\\c\\nd"} 1');
  });

  it('writes the header alone for a family with no sample', () => {
    expect(renderMetricFamily('x', 'gauge', 'h', [])).toHaveLength(2);
  });
});
