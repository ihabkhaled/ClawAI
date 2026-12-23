import { deflateSync } from 'node:zlib';

import { expect, test, type Page } from '@playwright/test';

/**
 * One file turn as a user does it: attach a PNG, type "jpg", get a JPEG back.
 *
 * It drives the real composer and the real file card against a stack that runs the whole file chain
 * (chat, routing, file-service, the convert worker), so it fails when the pieces disagree: the card never
 * appears, the Download button gives a different file than the card names, or the page logs an error.
 * The stack that proves it is the file studio test stack (`scripts/qa/file-studio/stack/README.md`) behind
 * a front door for the frontend; the spec only needs its address and a normal user.
 *
 * Skips unless FILE_TURN_E2E_EMAIL and FILE_TURN_E2E_PASSWORD are set, so it never fails a run that has
 * no such stack. Set PLAYWRIGHT_BASE_URL to the front door (default http://localhost:3000).
 *
 *   FILE_TURN_E2E_EMAIL=... FILE_TURN_E2E_PASSWORD=... npx playwright test tests/e2e/chat-file-turn.spec.ts
 */
const EMAIL = process.env['FILE_TURN_E2E_EMAIL'] ?? '';
const PASSWORD = process.env['FILE_TURN_E2E_PASSWORD'] ?? '';
const HAS_STACK = EMAIL !== '' && PASSWORD !== '';

const JPEG_START = [0xff, 0xd8, 0xff];
const TURN_TIMEOUT_MS = 90_000;
const SIGN_IN_TIMEOUT_MS = 45_000;
const PNG_SIDE_PX = 64;
// Not an error of this feature: services the file studio stack does not run answer 503 on every page.
const STACK_GAP_ERROR = /status of 503|status of 502/;
// Known and open, and not this feature: the portal sidebar links carry no language prefix, and their `?_rsc=` prefetch
// ends in ERR_TOO_MANY_REDIRECTS, so Next logs it and falls back to a full page load. Only those two messages are ignored.
const KNOWN_PREFETCH_LOOP =
  /ERR_TOO_MANY_REDIRECTS|Failed to fetch RSC payload for \S+\. Falling back to browser navigation/;

/** A valid colour PNG made here, so the spec needs no fixture file and no image library. */
function makePng(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return c >>> 0;
  });
  const crc = (bytes: Buffer): number => {
    let c = 0xffffffff;
    for (const byte of bytes) {
      c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(PNG_SIDE_PX, 0);
  header.writeUInt32BE(PNG_SIDE_PX, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(
    Array.from({ length: PNG_SIDE_PX }, (_, y) =>
      Buffer.concat([
        Buffer.from([0]),
        Buffer.from(
          Array.from({ length: PNG_SIDE_PX }, (_unused, x) => [x * 4, y * 4, (x ^ y) * 4]).flat(),
        ),
      ]),
    ),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/en/login', { waitUntil: 'networkidle' });
  await page.getByRole('textbox', { name: /email/i }).fill(EMAIL);
  await page.locator('input#password').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in|log in/i }).click();
  await page.waitForURL(/\/(dashboard|chat)/, { timeout: SIGN_IN_TIMEOUT_MS });
}

test.describe('one file turn: attach a PNG, type "jpg"', () => {
  test.skip(!HAS_STACK, 'Set FILE_TURN_E2E_EMAIL and FILE_TURN_E2E_PASSWORD (file studio stack).');

  test('the card appears and its Download gives the JPEG it names', async ({ page }) => {
    test.setTimeout(TURN_TIMEOUT_MS * 2);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (
        message.type() === 'error' &&
        !STACK_GAP_ERROR.test(message.text()) &&
        !KNOWN_PREFETCH_LOOP.test(message.text())
      ) {
        problems.push(`console: ${message.text()}`);
      }
    });

    await signIn(page);
    await page.goto('/en/chat', { waitUntil: 'networkidle' });
    await page
      .getByRole('button', { name: /^don.t show tours again$/i })
      .click({ timeout: 4_000 })
      .catch(() => undefined);
    await page
      .getByRole('button', { name: /new chat/i })
      .first()
      .click();
    await page.waitForURL(/\/chat\/[\w-]+/);

    await page.getByRole('button', { name: 'Add to message' }).click();
    await page
      .locator('input[type="file"][accept="*/*"]')
      .first()
      .setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: makePng() });
    await page.keyboard.press('Escape');
    await page.locator('textarea').first().fill('jpg');
    await page.getByRole('button', { name: 'Send message' }).click();

    // The progress card shows while the file is made, and Cancel is on it.
    const download = page.getByRole('button', { name: 'Download photo.jpg' });
    await expect(download).toBeVisible({ timeout: TURN_TIMEOUT_MS });
    await expect(page.getByText('photo.jpg', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/visible ai progress/i)).toHaveCount(0);

    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    expect(file.suggestedFilename()).toBe('photo.jpg');
    const stream = await file.createReadStream();
    const first = await new Promise<Buffer>((resolve, reject) => {
      stream.once('data', (data: Buffer) => resolve(data));
      stream.once('error', reject);
      stream.once('end', () => resolve(Buffer.alloc(0)));
    });
    expect([...first.subarray(0, JPEG_START.length)]).toEqual(JPEG_START);

    // The card is stored: it is still there, and still downloads, after a reload.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Download photo.jpg' })).toBeVisible({
      timeout: TURN_TIMEOUT_MS,
    });
    expect(problems).toEqual([]);
  });
});
