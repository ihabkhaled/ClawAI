import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

import { findAxeViolations } from './axe';

/** Where the screenshots go: the lane's reports folder (CONN_SHOTS), or `tmp/` of the repo when run by hand. */
const SHOTS_DIR =
  process.env['CONN_SHOTS'] ?? resolve(process.cwd(), '../../tmp/connections-shots');

/** One screenshot for a person to look at. The portal scrolls inside its main area, so the window grows to the content. */
export async function shot(page: Page, name: string, growToContent = true): Promise<string> {
  const file = join(SHOTS_DIR, `${name}.png`);
  mkdirSync(dirname(file), { recursive: true });
  const viewport = page.viewportSize();
  if (growToContent && viewport !== null) {
    const height = await page.evaluate(() =>
      Math.min(
        3000,
        Math.max(
          document.documentElement.scrollHeight,
          ...[...document.querySelectorAll('main, [data-scroll-container], div')]
            .filter((el) => el.scrollHeight > el.clientHeight + 40 && el.clientHeight > 200)
            .map((el) => el.scrollHeight + (window.innerHeight - el.clientHeight)),
        ),
      ),
    );
    if (height > viewport.height) {
      await page.setViewportSize({ width: viewport.width, height });
    }
  }
  await page.screenshot({ path: file });
  if (viewport !== null) {
    await page.setViewportSize(viewport);
  }
  return file;
}

/** A picture of one element alone: the window grows tall enough to hold it, then goes back. */
export async function shotElement(target: Locator, name: string): Promise<string> {
  const file = join(SHOTS_DIR, `${name}.png`);
  mkdirSync(dirname(file), { recursive: true });
  const page = target.page();
  const viewport = page.viewportSize();
  if (viewport !== null) {
    await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, 1400) });
  }
  await target.scrollIntoViewIfNeeded();
  await target.screenshot({ path: file });
  if (viewport !== null) {
    await page.setViewportSize(viewport);
  }
  return file;
}

/** A locale's own text for a key, read from the i18n file, so a test never carries a sentence of its own. */
export function localeText(locale: string, key: string): string {
  const source = readFileSync(resolve(process.cwd(), `src/lib/i18n/locales/${locale}.ts`), 'utf8');
  // eslint-disable-next-line security/detect-non-literal-regexp -- a key and a locale the spec names itself
  const match = new RegExp(`\\b${key}: '((?:[^'\\\\]|\\\\.)*)'`, 'u').exec(source);
  if (match?.[1] === undefined) {
    throw new Error(`no "${key}" in the ${locale} locale`);
  }
  return match[1].replaceAll("\\'", "'");
}

/** No sideways scroll, and every named element lies inside the window. */
export async function expectFits(
  page: Page,
  label: string,
  selectors: string[] = [],
): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect.soft(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(1);
  for (const selector of selectors) {
    const boxes = await page.locator(selector).evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, right: rect.right };
      }),
    );
    const width = page.viewportSize()?.width ?? 0;
    for (const box of boxes) {
      expect
        .soft(box.left, `${label}: ${selector} starts left of the window`)
        .toBeGreaterThanOrEqual(-1);
      expect
        .soft(box.right, `${label}: ${selector} ends right of the window`)
        .toBeLessThanOrEqual(width + 1);
    }
  }
}

/** Axe with no serious or critical violation. Lesser ones are listed on the test, not hidden. */
export async function expectAxeClean(
  page: Page,
  info: TestInfo,
  label: string,
  include = 'body',
): Promise<void> {
  const violations = await findAxeViolations(page, include);
  const heavy = violations.filter((line) => /\[(serious|critical)\]/u.test(line));
  for (const line of violations.filter((entry) => !heavy.includes(entry))) {
    info.annotations.push({ type: 'axe-minor', description: `${label}: ${line.slice(0, 300)}` });
  }
  expect.soft(heavy, `axe serious or critical violations on ${label}`).toEqual([]);
}
