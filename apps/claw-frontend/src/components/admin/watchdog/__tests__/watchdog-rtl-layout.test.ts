import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOTS = ['src/components/admin/watchdog', 'src/app/(portal)/admin/security/watchdog'];

/** A class that stays on one side of the screen when the page turns right-to-left. */
const PHYSICAL_CLASS =
  /(?<=[\s"'`:])-?(?:(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr|scroll-pl|scroll-pr)-(?:\d|\[|auto|px|full)|(?:text|float|clear)-(?:left|right)\b|(?:border|rounded)-[lr](?=[\s"'`]))/u;

/** An arrow that points along the reading direction. */
const HORIZONTAL_ICON = /<(?:Chevron|Arrow)(?:Left|Right)\b[^>]*>/gu;

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sources(path);
    }
    return entry.name.endsWith('.tsx') ? [path] : [];
  });
}

const files = ROOTS.flatMap((root) => sources(join(process.cwd(), root)));

describe('watchdog pages in a right-to-left layout', () => {
  it('finds the pages and components', () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it('catches a physical class and accepts a logical one', () => {
    expect(PHYSICAL_CLASS.test('className="ml-2"')).toBe(true);
    expect(PHYSICAL_CLASS.test('className="md:text-left"')).toBe(true);
    expect(PHYSICAL_CLASS.test('className="ms-2 text-start border-border rounded-lg"')).toBe(false);
  });

  it.each(files)('uses only logical spacing and alignment: %s', (file) => {
    expect(PHYSICAL_CLASS.exec(readFileSync(file, 'utf8'))?.[0]).toBeUndefined();
  });

  it.each(files)('mirrors every left or right arrow: %s', (file) => {
    const icons = readFileSync(file, 'utf8').match(HORIZONTAL_ICON) ?? [];
    expect(icons.filter((icon) => !icon.includes('rtl:rotate-180'))).toEqual([]);
  });
});
