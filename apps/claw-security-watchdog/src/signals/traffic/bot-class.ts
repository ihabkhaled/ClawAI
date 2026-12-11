/**
 * Who is asking: a crawler nginx proved (`verified`), one that lied about being a crawler (`fake`),
 * automation that claims nothing we can check, or what looks like a browser. Only nginx's verdict is
 * proof; everything read from the user agent is the sender's own claim.
 */
import { scannerNameOf } from '../../watchers/log/signatures/scanner-agents';
import type { ParsedNginxAccessLine } from '../../watchers/log/types';

export type BotClass =
  'verified-crawler' | 'fake-crawler' | 'unchecked-crawler' | 'automation' | 'browser';

export interface ClientClass {
  botClass: BotClass;
  /** The crawler operator or the tool. '' for a browser. */
  name: string;
}

const TOOLS: readonly (readonly [marker: string, name: string])[] = [
  ['curl/', 'curl'],
  ['wget/', 'Wget'],
  ['python-requests', 'python-requests'],
  ['python-urllib', 'Python urllib'],
  ['aiohttp', 'aiohttp'],
  ['python-httpx', 'python-httpx'],
  ['go-http-client', 'Go HTTP client'],
  ['okhttp', 'OkHttp'],
  ['apache-httpclient', 'Apache HttpClient'],
  ['java/', 'Java'],
  ['node-fetch', 'node-fetch'],
  ['axios/', 'axios'],
  ['undici', 'undici'],
  ['libwww-perl', 'libwww-perl'],
  ['scrapy', 'Scrapy'],
  ['headlesschrome', 'Headless Chrome'],
  ['puppeteer', 'Puppeteer'],
  ['playwright', 'Playwright'],
  ['postmanruntime', 'Postman'],
];
const SELF_DECLARED_BOT = /bot\b|bot\/|spider|crawler/;

function automationName(userAgent: string): string | null {
  const agent = userAgent.trim().toLowerCase();
  if (agent === '' || agent === '-') return 'no user agent';
  const known = scannerNameOf(agent) ?? TOOLS.find(([marker]) => agent.includes(marker))?.[1];
  if (known !== undefined) return known;
  if (SELF_DECLARED_BOT.test(agent)) return 'other bot';
  return agent.startsWith('mozilla/') ? null : 'other client';
}

export function classifyClient(line: ParsedNginxAccessLine): ClientClass {
  const claimed = line.crawlerClaimed === '-' ? '' : line.crawlerClaimed;
  if (line.crawlerVerdict === 'verified') return { botClass: 'verified-crawler', name: claimed };
  if (line.crawlerVerdict === 'fake') return { botClass: 'fake-crawler', name: claimed };
  if (line.crawlerVerdict === 'unchecked') return { botClass: 'unchecked-crawler', name: claimed };
  const tool = automationName(line.userAgent);
  return tool === null ? { botClass: 'browser', name: '' } : { botClass: 'automation', name: tool };
}
