import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { expect, type Page } from '@playwright/test';

/**
 * WCAG 2.x A and AA rules from `axe-core`, which is already installed with the lint toolchain.
 * A missing library fails the test: an accessibility check that quietly does nothing is not one.
 */
const AXE_SOURCE = readFileSync(
  createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js'),
  'utf8',
);

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

type AxeViolation = {
  id: string;
  impact: string | null;
  nodes: { target: string[]; failureSummary?: string }[];
};

type AxeRunner = {
  run: (
    context: { include: string[]; exclude: string[] },
    options: { runOnly: { type: 'tag'; values: string[] } },
  ) => Promise<{ violations: AxeViolation[] }>;
};

/** One line per failing element, so a red run names what to fix. */
export async function findAxeViolations(
  page: Page,
  include = 'body',
  exclude: string[] = [],
): Promise<string[]> {
  // `evaluate` runs through the debugger protocol, so the page's CSP does not block it.
  await page.evaluate(AXE_SOURCE);
  // Entry animations fade text in; a colour measured halfway through one is not what is read.
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
    await Promise.race([
      Promise.allSettled(finite.map((animation) => animation.finished)),
      new Promise((resolve) => setTimeout(resolve, 3_000)),
    ]);
  });
  const violations = await page.evaluate(
    async ({ context, tags }) => {
      const runner = (window as Window & { axe?: unknown }).axe as AxeRunner;
      const result = await runner.run(context, { runOnly: { type: 'tag', values: tags } });
      return result.violations;
    },
    { context: { include: [include], exclude }, tags: WCAG_TAGS },
  );
  return violations.flatMap((violation) =>
    violation.nodes.map(
      (node) =>
        `${violation.id} [${violation.impact ?? 'unknown'}] ${node.target.join(' ')} :: ${(node.failureSummary ?? '').replaceAll(/\s+/g, ' ')}`,
    ),
  );
}

/**
 * A soft assertion: the test still fails, but carries on, so one run names every defective screen.
 */
export async function expectNoAxeViolations(
  page: Page,
  label: string,
  include = 'body',
  exclude: string[] = [],
): Promise<void> {
  const violations = await findAxeViolations(page, include, exclude);
  expect.soft(violations, `axe violations on ${label}`).toEqual([]);
}
