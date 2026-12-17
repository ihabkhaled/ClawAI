import { expect, test, type Page, type Route } from '@playwright/test';

import {
  canRunOnStack,
  type CreatedUser,
  type LocalStack,
  NO_STACK_CREDENTIALS,
  openLocalStack,
  openSignedInContext,
} from './helpers/local-stack';
import { settle } from './helpers/settle';

/**
 * Deep research in chat (ADR-307), with the network mocked.
 *
 * Signs in to a LOCAL stack as a throw-away user and creates one real thread; everything the feature
 * reads or writes (`/research/deep/*`, the message send and the message list) is answered by this
 * file, so no job runs, nothing is charged and no provider is called. Covers: send, the paid
 * consent, the no-credit refusal, progress with the place in line, finish, a partial report,
 * cancel, and a phone-width layout.
 */
test.use({ ignoreHTTPSErrors: true });
test.setTimeout(300_000);

const JOB_ID = 'job-e2e-1';
const REPORT = '# Report\n\nFinding one [1]. Finding two [2].';

type JobState = Record<string, unknown>;

type Mock = {
  eligibility: Record<string, unknown>;
  job: JobState;
  assistantContent: string;
  sentBodies: Array<Record<string, unknown>>;
  cancelled: number;
  messages: Array<Record<string, unknown>>;
};

const allowance = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  size: 'STANDARD',
  limit: 5,
  used: 2,
  remaining: 3,
  priceMicroUsd: 1_000_000,
  creditAvailableMicroUsd: 5_000_000,
  exempt: false,
  blockedBy: null,
  ...over,
});

const eligibility = (a: Record<string, unknown>): Record<string, unknown> => ({
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 5,
  jobsUsedThisMonth: 2,
  estimatedMaxCostMicroUsd: 0,
  pricesSet: true,
  allowance: a,
  queueLength: 0,
  running: 0,
});

const runningJob = (over: JobState = {}): JobState => ({
  id: JOB_ID,
  status: 'RUNNING',
  stage: 'READING',
  queuePosition: null,
  queriesUsed: 14,
  pagesRead: 33,
  sourcesFound: 80,
  createdAt: new Date().toISOString(),
  finishedAt: null,
  threadId: null,
  ...over,
});

const finishedJob = (status: string): JobState =>
  runningJob({
    status,
    stage: 'DONE',
    finishedAt: new Date().toISOString(),
    coverage: {
      searches: 40,
      linksSeen: 500,
      pagesRead: 120,
      pagesNotOpened: 7,
      languages: ['en', 'fr'],
    },
    sources: [
      {
        index: 1,
        url: 'https://example.org/one',
        host: 'example.org',
        title: 'First source',
        sourceType: 'NEWS',
        language: 'en',
        ownershipLabel: 'INDEPENDENT',
        readRoute: 'LIVE',
      },
      {
        index: 2,
        url: 'https://example.net/two',
        host: 'example.net',
        title: 'Second source',
        sourceType: 'BLOG',
        language: 'fr',
        ownershipLabel: 'STATE',
        readRoute: 'ARCHIVE',
      },
    ],
  });

const json = (route: Route, body: unknown, status = 200): Promise<void> =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Answers every call the feature makes. `mock` is read on each request, so a test can change it live. */
async function mockNetwork(page: Page, threadId: string, mock: Mock): Promise<void> {
  await page.route('**/api/v1/deep-research/preflight', (route) =>
    json(route, {
      provider: 'p',
      model: 'm',
      contextWindowTokens: 128_000,
      maxOutputTokens: 16_000,
      warnings: [],
      estimatedTokens: 30_000,
      remainingTokens: null,
      fits: true,
    }),
  );
  await page.route('**/api/v1/research/deep/eligibility', (route) => json(route, mock.eligibility));
  await page.route(`**/api/v1/research/deep/jobs/${JOB_ID}/cancel`, (route) => {
    mock.cancelled += 1;
    mock.job = runningJob({
      status: 'CANCELLED',
      stage: null,
      finishedAt: new Date().toISOString(),
    });
    return json(route, mock.job);
  });
  await page.route(`**/api/v1/research/deep/jobs/${JOB_ID}`, (route) => json(route, mock.job));
  await page.route('**/api/v1/chat-messages', async (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    mock.sentBodies.push(body);
    const now = new Date().toISOString();
    mock.messages = [
      message('m-user', 'user', String(body['content']), null, now),
      message(
        'm-assistant',
        'assistant',
        mock.assistantContent,
        { type: 'deep_research', deepResearch: { jobId: JOB_ID, state: 'RESEARCHING' } },
        now,
      ),
    ];
    return json(route, mock.messages[0], 201);
  });
  await page.route(`**/api/v1/chat-messages/thread/${threadId}**`, (route) =>
    json(route, {
      data: mock.messages.map((entry) =>
        entry['id'] === 'm-assistant' ? { ...entry, content: mock.assistantContent } : entry,
      ),
      meta: { total: mock.messages.length, limit: 50, nextBefore: null },
    }),
  );
}

function message(
  id: string,
  role: string,
  content: string,
  metadata: Record<string, unknown> | null,
  createdAt: string,
): Record<string, unknown> {
  return {
    id,
    threadId: 'x',
    role,
    content,
    provider: null,
    model: null,
    routingMode: null,
    routerModel: null,
    usedFallback: false,
    inputTokens: null,
    outputTokens: null,
    feedback: null,
    latencyMs: null,
    metadata,
    createdAt,
  };
}

async function pickDeepResearch(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Add to message/ }).click();
  await page.getByRole('button', { name: /Web research/ }).click();
  await page.getByRole('radio', { name: /Deep research/ }).click();
  await page.keyboard.press('Escape');
}

async function ask(page: Page, text: string): Promise<void> {
  await page.getByPlaceholder('Type your message...').fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

let stack: LocalStack;
let account: CreatedUser;
let threadId: string;

test.describe('Deep research in chat (mocked network)', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    account = await stack.createUser('deepchat');
    const created = await stack.call(account.accessToken, 'POST', '/chat-threads', {
      title: 'Deep research e2e',
    });
    threadId = String(created.data?.['id']);
  });

  test.afterAll(async () => {
    await stack?.dispose();
  });

  const fresh = (a: Record<string, unknown>, job: JobState): Mock => ({
    eligibility: eligibility(a),
    job,
    assistantContent: '',
    sentBodies: [],
    cancelled: 0,
    messages: [],
  });

  async function open(
    browser: Parameters<typeof openSignedInContext>[0],
    mock: Mock,
    viewport = { width: 1280, height: 900 },
  ): Promise<Page> {
    const context = await openSignedInContext(browser, account, viewport);
    const page = await context.newPage();
    await mockNetwork(page, threadId, mock);
    await page.goto(`/chat/${threadId}`, { timeout: 180_000 });
    await settle(page);
    return page;
  }

  test('an included job: send, progress, finish, report with sources and coverage', async ({
    browser,
  }) => {
    const mock = fresh(allowance(), runningJob());
    const page = await open(browser, mock);
    await pickDeepResearch(page);
    await ask(page, 'How is lithium recovered from used batteries?');

    // Included in the plan and nothing to warn about: no box, the message goes out as Deep research.
    await expect.poll(() => mock.sentBodies.length).toBe(1);
    expect(mock.sentBodies[0]).toMatchObject({ researchMode: 'DEEP_RESEARCH' });
    expect(mock.sentBodies[0]?.['confirmedPaid']).toBeUndefined();
    expect(typeof mock.sentBodies[0]?.['clientRequestId']).toBe('string');

    const card = page.getByTestId('deep-research-card');
    await expect(card).toContainText('Reading pages');
    await expect(card).toContainText('14 searches, 33 pages read, 80 sources');
    await expect(card).toContainText('You can leave this page');

    mock.job = finishedJob('COMPLETED');
    mock.assistantContent = REPORT;
    await page.reload();
    await expect(page.getByTestId('deep-research-report')).toBeVisible();
    await expect(page.getByTestId('deep-research-coverage')).toContainText('read 120 pages');
    await expect(page.getByRole('heading', { name: 'Report' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Summarize' })).toBeVisible();
    await page.getByText(/^Sources \(2\)/).click();
    await expect(page.getByText('State-backed')).toBeVisible();
    await expect(page.getByText('From an archive copy')).toBeVisible();
  });

  test('a paid job asks for consent every time, with the price from the server', async ({
    browser,
  }) => {
    const mock = fresh(allowance({ remaining: 0, used: 5 }), runningJob());
    const page = await open(browser, mock);
    await pickDeepResearch(page);
    await ask(page, 'Compare heat pumps and gas boilers');

    const box = page.getByTestId('deep-research-gate');
    await expect(box).toContainText('This one costs $1.00 from your credit');
    expect(mock.sentBodies).toHaveLength(0);

    // A double click on the confirm button sends once.
    const confirm = page.getByTestId('deep-research-gate-confirm');
    await confirm.dblclick();
    await expect.poll(() => mock.sentBodies.length).toBe(1);
    await page.waitForTimeout(500);
    expect(mock.sentBodies).toHaveLength(1);
    expect(mock.sentBodies[0]).toMatchObject({
      researchMode: 'DEEP_RESEARCH',
      confirmedPaid: true,
      confirmedPriceMicroUsd: 1_000_000,
    });
  });

  test('no credit and no monthly count: a refusal with the top-up link, nothing is sent', async ({
    browser,
  }) => {
    const mock = fresh(
      allowance({
        remaining: 0,
        used: 5,
        creditAvailableMicroUsd: 0,
        blockedBy: 'NO_CREDIT_OR_LIMIT',
      }),
      runningJob(),
    );
    const page = await open(browser, mock);
    await pickDeepResearch(page);
    await ask(page, 'Anything');
    const box = page.getByTestId('deep-research-gate');
    await expect(box).toContainText('You have no credit or monthly limit');
    await expect(box.getByRole('link', { name: 'Add credit' })).toHaveAttribute('href', /billing/);
    await expect(page.getByTestId('deep-research-gate-confirm')).toHaveCount(0);
    expect(mock.sentBodies).toHaveLength(0);
  });

  test('the entry is absent while the feature is switched off', async ({ browser }) => {
    const mock = fresh(allowance(), runningJob());
    mock.eligibility = { ...eligibility(allowance()), available: false, reason: 'SWITCHED_OFF' };
    const page = await open(browser, mock);
    await page.getByRole('button', { name: /^Add to message/ }).click();
    await page.getByRole('button', { name: /Web research/ }).click();
    await expect(page.getByRole('radio', { name: /Automatic|Auto/ }).first()).toBeVisible();
    await expect(page.getByRole('radio', { name: /Deep research/ })).toHaveCount(0);
  });

  test('a queued job shows its place; a partial report says so; cancel asks first', async ({
    browser,
  }) => {
    const mock = fresh(
      allowance(),
      runningJob({ status: 'QUEUED', stage: null, queuePosition: 2 }),
    );
    const page = await open(browser, mock);
    await pickDeepResearch(page);
    await ask(page, 'Solar panel recycling in the EU');
    await expect(page.getByTestId('deep-research-card')).toContainText('Waiting in line: place 2');

    // Cancel needs a confirmation, and keeping the job changes nothing.
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Keep running' }).click();
    expect(mock.cancelled).toBe(0);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel job' }).click();
    await expect.poll(() => mock.cancelled).toBe(1);
    await expect(page.getByTestId('deep-research-card')).toContainText('This job was cancelled.');

    // A partial report: the notice is shown, the sources are kept.
    mock.job = finishedJob('COMPLETED_PARTIAL');
    mock.assistantContent = REPORT;
    await page.reload();
    await expect(page.getByRole('note')).toContainText('shorter than planned');
  });

  test('on a phone nothing is cut off and the card stays inside the screen', async ({
    browser,
  }) => {
    const mock = fresh(allowance(), runningJob());
    const page = await open(browser, mock, { width: 360, height: 740 });
    await pickDeepResearch(page);
    await ask(page, 'A phone sized question');
    const card = page.getByTestId('deep-research-card');
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360 + 1);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
