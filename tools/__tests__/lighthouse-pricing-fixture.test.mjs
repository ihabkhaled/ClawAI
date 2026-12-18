import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ARTICLE_PATH,
  ARTICLE_ROUTES,
  ARTICLE_SLUG,
  BOARD_PATH,
  CATALOG_PATH,
  LIGHTHOUSE_BOARD,
  LIGHTHOUSE_PLAN_CATALOG,
  createCatalogServer,
} from '../../apps/claw-frontend/scripts/lighthouse-pricing-fixture.mjs';

// The Lighthouse job has no backend. Without this fixture /en and
// /en/pricing audited the "pricing unavailable" state, and the 503 in the
// console kept the gate red on main (best-practices 0.96).
const WORKFLOW = join(import.meta.dirname, '..', '..', '.github', 'workflows', 'lighthouse.yml');

async function withServer(run) {
  const server = createCatalogServer('token');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${String(port)}`);
  } finally {
    server.close();
  }
}

test('the fixture answers like auth-service: service token required', async () => {
  await withServer(async (origin) => {
    assert.equal((await fetch(`${origin}${CATALOG_PATH}`)).status, 401);
    const ok = await fetch(`${origin}${CATALOG_PATH}`, {
      headers: { authorization: 'Service token' },
    });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).length, LIGHTHOUSE_PLAN_CATALOG.length);
  });
});

test('every fixture plan has the fields the pricing page renders', () => {
  const required = [
    'id',
    'slug',
    'name',
    'displayOrder',
    'isDefault',
    'isPopular',
    'prices',
    'features',
  ];
  for (const plan of LIGHTHOUSE_PLAN_CATALOG) {
    for (const field of required) {
      assert.ok(field in plan, `${plan.id} lacks ${field}`);
    }
    assert.ok(
      plan.prices.some((price) => price.billingInterval === 'MONTHLY'),
      `${plan.id} has no monthly price`,
    );
    assert.match(
      plan.description,
      /Lighthouse fixture/u,
      'fixture data must say it is fixture data',
    );
  }
});

test('the fixture catalogue carries the Deep research fields, so the launched page is audited, not a 404', () => {
  const lighthouserc = readFileSync(
    join(import.meta.dirname, '..', '..', 'apps', 'claw-frontend', 'lighthouserc.json'),
    'utf8',
  );
  if (!lighthouserc.includes('/features/deep-research')) {
    return;
  }
  for (const plan of LIGHTHOUSE_PLAN_CATALOG) {
    assert.equal(typeof plan.deepResearchJobsPerMonth, 'number', `${plan.id} hides Deep research`);
    assert.ok(['STANDARD', 'LARGE'].includes(plan.deepResearchJobSize), `${plan.id} job size`);
  }
});

test('the Lighthouse workflow starts the fixture and points the frontend at it', () => {
  const workflow = readFileSync(WORKFLOW, 'utf8');
  assert.match(workflow, /scripts\/lighthouse-pricing-fixture\.mjs/u);
  assert.match(workflow, /AUTH_SERVICE_URL: http:\/\/127\.0\.0\.1:4901/u);
  assert.match(workflow, /INTER_SERVICE_AUTH_TOKEN: lighthouse-fixture/u);
});

test('the guest Board is served by the fixture and both audit steps point THREADS_SERVICE_URL at it', async () => {
  await withServer(async (origin) => {
    const response = await fetch(`${origin}${BOARD_PATH}?page=1&limit=12`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).items.length, LIGHTHOUSE_BOARD.items.length);
  });
  const workflow = readFileSync(WORKFLOW, 'utf8');
  const wired = workflow.match(/THREADS_SERVICE_URL: http:\/\/127\.0\.0\.1:4901/gu) ?? [];
  assert.equal(wired.length, 2, 'the first pass and the retry must both see the Board fixture');
});

test('the audited Thread article is one the fixture serves, with every call its page makes', async () => {
  for (const file of ['lighthouserc.json', 'lighthouserc.pr.json']) {
    const path = join(import.meta.dirname, '..', '..', 'apps', 'claw-frontend', file);
    const urls = JSON.parse(readFileSync(path, 'utf8')).ci.collect.url;
    assert.ok(
      urls.includes(`http://localhost:3000/en/threads/${ARTICLE_SLUG}`),
      `${file} must audit the fixture article`,
    );
  }
  await withServer(async (origin) => {
    for (const route of Object.keys(ARTICLE_ROUTES)) {
      const [method, path] = route.split(' ');
      const response = await fetch(`${origin}${path}`, { method });
      assert.equal(response.status, 200, route);
    }
    const article = await (await fetch(`${origin}${ARTICLE_PATH}`)).json();
    assert.equal(article.slug, ARTICLE_SLUG);
    assert.match(article.content.markdown, /test data for the Lighthouse job/u);
    assert.ok(
      article.content.citations.length > 0,
      'the JSON-LD and the sources list need citations',
    );
    assert.equal((await fetch(`${origin}${ARTICLE_PATH}-missing`)).status, 404);
  });
});

test('the build proxies the article page browser calls to the fixture', () => {
  const workflow = readFileSync(WORKFLOW, 'utf8');
  // Next reads rewrites at build time, so the variable has to be on the build step.
  assert.match(
    workflow,
    /- name: Build frontend\r?\n\s+env:\r?\n\s+CLAW_DEV_API_PROXY_TARGET: http:\/\/127\.0\.0\.1:4901\r?\n\s+run: npm run build --workspace=claw-frontend/u,
  );
});
