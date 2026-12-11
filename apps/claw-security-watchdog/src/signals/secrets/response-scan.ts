/**
 * Reads our own public pages and their scripts through the edge and looks for key shapes in what
 * comes back (ADR-283). A key built into a script bundle is the usual way one reaches the browser.
 */
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities/url-guard';
import type { DetectorFinding } from '../../watchers/log/types';
import type { SecretLeakDetector } from './secret-leak.detector';

const PAGES: readonly string[] = ['/', '/en', '/en/login', '/robots.txt', '/api/v1/health'];
const MAX_SCRIPTS = 40;
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const SCRIPT_PATH = /\/_next\/static\/[A-Za-z0-9_./-]{1,200}\.js/g;
export const RESPONSE_SCAN_USER_AGENT = 'ClawAI-Watchdog-ResponseScan/1.0';

export type PageFetcher = (url: string) => Promise<string | null>;

export interface ResponseScanResult {
  /** Pages and scripts that were read. 0 means nothing could be checked. */
  checked: number;
  findings: DetectorFinding[];
}

/** The start of a body: a huge or endless answer is cut, never held whole. */
async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BODY_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel();
  return Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString('utf8');
}

async function fetchPage(url: string): Promise<string | null> {
  try {
    // The only host allowed is the one the operator configured, which is the host of this URL.
    const response = await fetch(assertSafeRequestUrl(url, declaredHost(url)), {
      headers: { 'user-agent': RESPONSE_SCAN_USER_AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return await readCapped(response);
  } catch {
    return null;
  }
}

export async function scanPublicResponses(
  edgeUrl: string,
  detector: SecretLeakDetector,
  nowMs: number,
  fetcher: PageFetcher = fetchPage,
): Promise<ResponseScanResult> {
  const origin = edgeUrl.replace(/\/+$/, '');
  const result: ResponseScanResult = { checked: 0, findings: [] };
  const scripts = new Set<string>();
  const check = async (path: string): Promise<string | null> => {
    const body = await fetcher(`${origin}${path}`);
    if (body === null) return null;
    result.checked += 1;
    result.findings.push(...detector.observe(body, { type: 'response', where: path }, nowMs));
    return body;
  };
  for (const page of PAGES) {
    const body = await check(page);
    for (const script of body?.match(SCRIPT_PATH) ?? []) {
      if (scripts.size < MAX_SCRIPTS) scripts.add(script);
    }
  }
  for (const script of scripts) await check(script);
  return result;
}
