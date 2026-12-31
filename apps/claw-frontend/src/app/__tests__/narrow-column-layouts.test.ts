// At 768px a side menu leaves about 450px. Columns chosen by the window's width overlapped there.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const read = (file: string): string =>
  readFileSync(join(__dirname, '..', '..', file), 'utf8').replaceAll('\r\n', '\n');

describe('layouts that sit beside a menu', () => {
  it('lays the routing rail out in columns only when the rail itself is wide', () => {
    const css = read('app/globals.css');
    const beforeRail = css.slice(0, css.indexOf('@container routing-rail'));

    expect(css).toContain('container: routing-rail / inline-size;');
    expect(beforeRail).not.toContain('repeat(4, minmax(0, 1fr))');
  });

  it('lays an admin plan-access row out by the width of the row', () => {
    const row = read('components/admin/feature-access/admin-plan-feature-access-row.tsx');

    expect(row).toContain('@container');
    expect(row).not.toContain('md:grid-cols');
  });

  it('moves page actions under the title instead of squeezing the title to a sliver', () => {
    const header = read('components/common/page-header.tsx');

    expect(header).toContain('sm:flex-wrap');
    expect(header).toContain('sm:basis-72');
  });

  it('labels every token chart with its own name, not the "show {count} points" button text', () => {
    for (const file of [
      'components/observability/pages/detail-charts.tsx',
      'components/observability/pages/overview-charts.tsx',
      'components/observability/explorer/consumption-tab.tsx',
      'components/observability/explorer/user-consumption-body.tsx',
    ]) {
      expect(read(file), file).not.toContain('seriesAria');
    }
  });
});
