// Retake: run from apps/claw-coding-agent, argument = absolute output folder. Invented sample data only.
const { createRequire } = require('module');
const { spawn } = require('child_process');
const req = createRequire(process.cwd() + '/package.json');
const { chromium } = req('@playwright/test');
const out = process.argv[2];
const model = {
  contextTokens: 200000,
  displayName: 'Sample Model',
  id: 'sample',
  isLocal: false,
  key: 'NOVA:sample',
  model: 'sample',
  provider: 'NOVA',
  source: 'connector',
  supportsStreaming: true,
  supportsStructuredOutput: true,
  supportsTools: true,
  supportsVision: true,
};
const state = (p) => ({
  agentMode: 'AUTO',
  agentRuns: {},
  artifacts: [],
  findings: [],
  tasks: [],
  history: [],
  modelWarnings: [],
  backendEnvironment: 'LOCAL',
  backendStatus: 'connected',
  backendUrl: 'https://example.test',
  frontendEnvironment: 'LOCAL',
  frontendUrl: 'https://example.test',
  backendCustomUrl: '',
  frontendCustomUrl: '',
  busy: false,
  connected: true,
  effortMode: 'ULTRA',
  speedMode: '1X',
  generationQueue: { active: [], capacity: 2, pending: [] },
  models: [model],
  selectedModel: model.key,
  routingMode: 'MANUAL_MODEL',
  permissionMode: 'ASK',
  viewDensity: 'full',
  user: { email: 'sam@example.test', id: 'u' },
  workspaceReadiness: {
    hasActiveFile: true,
    hasSelection: false,
    hasWorkspace: true,
    trusted: true,
    workspaceName: 'shop-demo',
  },
  workspaceScope: {
    folders: [{ key: 'shop', name: 'shop-demo' }],
    selectedFolderKey: 'shop',
    selectedFolderName: 'shop-demo',
  },
  ...p,
});
const row = (callId, group, verb, subject, st = 'done') => ({
  type: 'TOOL_ROW',
  callId,
  group,
  verb,
  subject,
  title: `${verb} ${subject}`,
  state: st,
  meta: '',
  reason: '',
});
(async () => {
  const server = spawn(process.execPath, ['scripts/serve-webview-fixture.mjs'], {
    env: { ...process.env, CLAW_FIXTURE_PORT: '4191' },
    stdio: 'ignore',
  });
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch('http://127.0.0.1:4191')).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    const shots = {
      'activity-timeline': {
        patch: {},
        async run(page, id, send) {
          for (const e of [
            row('1', 'read', 'Read', 'src/cart.ts'),
            row('2', 'read', 'Read', 'src/prices.ts'),
            row('3', 'search', 'Searched', 'applyDiscount'),
            {
              type: 'TOOL_NOTE',
              turnId: 't',
              text: 'The total is rounded once per line. I will round it once.',
            },
            row('4', 'edit', 'Edited', 'src/cart.ts'),
            {
              type: 'TOOL_DETAIL',
              callId: '4',
              added: 2,
              removed: 1,
              lines: [
                { sign: '-', text: 'return items.map(roundLine).reduce(sum, 0);' },
                { sign: '+', text: 'const total = items.reduce(sumExact, 0);' },
                { sign: '+', text: 'return roundOnce(total);' },
              ],
              truncated: false,
            },
            row('5', 'run', 'Running', 'npm test', 'running'),
            { type: 'TOOL_LIVE' },
          ])
            await send({ type: 'streamEvent', requestId: id, event: e });
          await send({
            type: 'extra',
            extra: 'plan-checklist',
            payload: {
              requestId: id,
              tasks: [
                { title: 'Find the rounding bug', status: 'done' },
                { title: 'Round the total once', status: 'done' },
                { title: 'Run the tests', status: 'in-progress' },
                { title: 'Summarize the change', status: 'pending' },
              ],
            },
          });
          await page.locator('.plan-checklist').waitFor();
          const edit = page.locator('.tool-row[data-call-id="4"]');
          const groups = page.locator('.tool-group:not([open]) summary');
          while ((await groups.count()) > 1 && !(await edit.isVisible()))
            await groups.last().click();
          const btn = edit.getByRole('button', { name: 'Show changes' });
          if (await btn.isVisible()) await btn.click();
        },
      },
      'bypass-permissions': {
        patch: { permissionMode: 'BYPASS_PERMISSIONS' },
        async run(page, id, send) {
          for (const e of [
            row('1', 'run', 'Ran', 'npm test'),
            row('2', 'edit', 'Edited', 'src/cart.test.ts'),
          ])
            await send({ type: 'streamEvent', requestId: id, event: e });
          await send({
            type: 'result',
            requestId: id,
            result: { content: 'Added a test for a discount on an odd total.' },
          });
        },
      },
    };
    for (const [name, shot] of Object.entries(shots)) {
      const page = await browser.newPage({
        viewport: { width: 640, height: 800 },
        deviceScaleFactor: 2,
        reducedMotion: 'reduce',
      });
      const send = (m) => page.evaluate((v) => window.__clawMock.send(v), m);
      await page.goto('http://127.0.0.1:4191');
      await send({ type: 'state', state: state(shot.patch) });
      await page.locator('#prompt').fill('Fix the cart total and add a test.');
      await page.locator('#composer').evaluate((f) => f.requestSubmit());
      const id = await page.evaluate(() => window.__clawMock.messages.at(-1).requestId);
      await shot.run(page, id, send);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/${name}.png` });
      await page.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
})();
