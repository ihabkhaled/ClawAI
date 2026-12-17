// Real captures for /features/deep-research. Run it AFTER launch against a build with a real, completed job.
// Usage: node scripts/qa/deep-research-browser/capture-marketing.mjs <baseUrl> <outDir>
// It signs nothing in and never starts a job: it only photographs public pages and a share link you pass in env.
// Never run it against the fake rig and commit the output: fake captures are not allowed (rule 66).
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const [baseUrl, outDir = 'tmp/dr-browser/real-captures'] = process.argv.slice(2);
if (!baseUrl) throw new Error('usage: capture-marketing.mjs <baseUrl> [outDir]');
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
for (const [name, width, height] of [
  ['phone', 360, 800],
  ['desktop', 1440, 900],
]) {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  await page.goto(`${baseUrl}/en/features/deep-research`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: resolve(outDir, `deep-research-${name}.png`), fullPage: true });
}
await browser.close();
console.log(`captured to ${outDir}; review them, then place the approved ones by hand.`);
