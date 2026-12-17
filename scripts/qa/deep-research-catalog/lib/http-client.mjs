// The only place the probe talks to a site. Polite by construction: the product's bot name, robots.txt obeyed on every
// URL (and on every redirect hop), one request at a time per host with a delay, a global cap on parallel requests,
// a timeout, a response size cap, private and local addresses refused, redirects re-checked, no retries.
// A block (401/403/429/451, a challenge page, a robots refusal) is a result. It is never routed around.
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

import { assertPublicHostName, guardedLookup } from './address-guard.mjs';
import { parseRobots, robotsCrawlDelaySeconds, robotsVerdict } from './robots.mjs';

/** The bot name research-service sends (RESEARCH_BOT_USER_AGENT in its fetch.constants.ts). */
export const PRODUCT_USER_AGENT = 'ClawAI-ResearchBot/1.0';
export const PRODUCT_ROBOTS_TOKEN = 'ClawAI-ResearchBot';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const READABLE_TYPE = /^(text\/|application\/(json|xml|xhtml\+xml|[\w.+-]*\+(json|xml)))/u;
const SAFE_PORTS = new Set(['', '80', '443', '8080', '8443']);

export class Semaphore {
  constructor(size) {
    this.free = Math.max(1, size);
    this.waiters = [];
  }

  async acquire() {
    if (this.free > 0) {
      this.free -= 1;
      return;
    }
    await new Promise((resolve) => this.waiters.push(resolve));
  }

  release() {
    const next = this.waiters.shift();
    if (next === undefined) {
      this.free += 1;
    } else {
      next();
    }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function failure(url, code, message, extra = {}) {
  return {
    url,
    finalUrl: url,
    status: 0,
    contentType: '',
    body: '',
    bytes: 0,
    truncated: false,
    redirects: 0,
    ms: 0,
    robots: { verdict: 'NOT_CHECKED', rule: null },
    error: { code, message },
    ...extra,
  };
}

function decodeBody(buffer, contentType) {
  const label = /charset=([\w-]+)/iu.exec(contentType)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(label, { fatal: false }).decode(buffer);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  }
}

export class PoliteClient {
  constructor(options) {
    this.options = options;
    this.userAgent = options.userAgent ?? PRODUCT_USER_AGENT;
    this.semaphore = new Semaphore(options.concurrency);
    this.chains = new Map();
    this.nextAllowed = new Map();
    this.robots = new Map();
    this.hostBlocks = new Map();
    this.deadHosts = new Map();
    this.requestCount = 0;
  }

  hostDelayMs(hostKey) {
    const robots = [...this.robots.entries()].find(
      ([origin]) => new URL(origin).host === hostKey,
    )?.[1]?.settled;
    const crawlDelayMs = robots?.crawlDelaySeconds == null ? 0 : robots.crawlDelaySeconds * 1000;
    return Math.max(this.options.hostDelayMs, Math.min(crawlDelayMs, this.options.maxCrawlDelayMs));
  }

  async gate(hostKey, task) {
    const previous = this.chains.get(hostKey) ?? Promise.resolve();
    const run = previous.then(async () => {
      const wait = (this.nextAllowed.get(hostKey) ?? 0) - Date.now();
      if (wait > 0) {
        await sleep(wait);
      }
      await this.semaphore.acquire();
      try {
        return await task();
      } finally {
        this.semaphore.release();
        this.nextAllowed.set(hostKey, Date.now() + this.hostDelayMs(hostKey));
      }
    });
    this.chains.set(
      hostKey,
      run.catch(() => undefined),
    );
    return run;
  }

  /** Test hook, programmatic only: hosts (host:port) or all hosts that may be local. Never reachable from the command line. */
  localAllowed(host) {
    return (
      this.options.allowLocalForTests === true ||
      (this.options.allowedLocalHosts ?? []).includes(host)
    );
  }

  parse(url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw Object.assign(new Error('not a URL'), { code: 'BAD_URL' });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw Object.assign(new Error(`scheme ${parsed.protocol} refused`), { code: 'BAD_URL' });
    }
    if (parsed.username !== '' || parsed.password !== '') {
      throw Object.assign(new Error('credentials in a URL refused'), { code: 'BAD_URL' });
    }
    if (!this.localAllowed(parsed.host)) {
      if (!SAFE_PORTS.has(parsed.port)) {
        throw Object.assign(new Error(`port ${parsed.port} refused`), { code: 'BAD_URL' });
      }
      assertPublicHostName(parsed.hostname);
    }
    return parsed;
  }

  /** One request, no redirects. Never throws. */
  requestOnce(parsed, accept, maxBytes) {
    return new Promise((resolve) => {
      const started = Date.now();
      const client = parsed.protocol === 'https:' ? https : http;
      let settled = false;
      const done = (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ ...value, ms: Date.now() - started });
        }
      };
      const request = client.request(
        parsed,
        {
          method: 'GET',
          agent: false,
          lookup: this.localAllowed(parsed.host) ? undefined : guardedLookup,
          headers: {
            'User-Agent': this.userAgent,
            Accept: accept,
            'Accept-Encoding': 'gzip, deflate',
            Connection: 'close',
          },
        },
        (response) => {
          const contentType = String(response.headers['content-type'] ?? '').toLowerCase();
          const status = response.statusCode ?? 0;
          const location = String(response.headers.location ?? '');
          const meta = { status, contentType, location, headers: response.headers };
          if (
            REDIRECTS.has(status) ||
            status === 204 ||
            !(contentType === '' || READABLE_TYPE.test(contentType))
          ) {
            response.destroy();
            done({
              ...meta,
              body: '',
              bytes: 0,
              truncated: false,
              bodySkipped: !REDIRECTS.has(status),
            });
            return;
          }
          const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase();
          const stream =
            encoding === 'gzip'
              ? response.pipe(zlib.createGunzip())
              : encoding === 'deflate'
                ? response.pipe(zlib.createInflate())
                : response;
          const chunks = [];
          let bytes = 0;
          let truncated = false;
          stream.on('data', (chunk) => {
            if (truncated) {
              return;
            }
            bytes += chunk.length;
            chunks.push(chunk);
            if (bytes > maxBytes) {
              truncated = true;
              response.destroy();
              stream.destroy();
              done({
                ...meta,
                body: decodeBody(Buffer.concat(chunks).subarray(0, maxBytes), contentType),
                bytes: maxBytes,
                truncated: true,
              });
            }
          });
          stream.on('end', () =>
            done({
              ...meta,
              body: decodeBody(Buffer.concat(chunks), contentType),
              bytes,
              truncated: false,
            }),
          );
          stream.on('error', (error) =>
            done({
              ...meta,
              status: 0,
              body: '',
              bytes,
              truncated: false,
              error: { code: error.code ?? 'STREAM', message: error.message },
            }),
          );
        },
      );
      const timer = setTimeout(() => {
        request.destroy();
        done({
          status: 0,
          contentType: '',
          location: '',
          body: '',
          bytes: 0,
          truncated: false,
          error: { code: 'TIMEOUT', message: `no answer in ${this.options.timeoutMs} ms` },
        });
      }, this.options.timeoutMs);
      request.on('error', (error) =>
        done({
          status: 0,
          contentType: '',
          location: '',
          body: '',
          bytes: 0,
          truncated: false,
          error: { code: error.code ?? 'NETWORK', message: error.message },
        }),
      );
      this.requestCount += 1;
      request.end();
    });
  }

  async robotsFor(parsed) {
    const origin = parsed.origin;
    if (!this.robots.has(origin)) {
      const entry = { promise: null, settled: null };
      entry.promise = this.loadRobots(origin).then((value) => {
        entry.settled = value;
        return value;
      });
      this.robots.set(origin, entry);
    }
    return this.robots.get(origin).promise;
  }

  async loadRobots(origin) {
    const result = await this.get(`${origin}/robots.txt`, {
      accept: 'text/plain,*/*;q=0.5',
      skipRobots: true,
      maxBytes: 512 * 1024,
    });
    const base = {
      status: result.status,
      parsed: { groups: [], sitemaps: [] },
      crawlDelaySeconds: null,
      sitemaps: [],
      verdict: 'ALLOWED',
    };
    if (result.error !== null && result.error !== undefined) {
      return { ...base, verdict: 'UNAVAILABLE', error: result.error };
    }
    if ([401, 403, 429].includes(result.status)) {
      return { ...base, verdict: 'BLOCKED' };
    }
    if (result.status >= 500) {
      return { ...base, verdict: 'DISALLOWED_UNREACHABLE' };
    }
    if (result.status === 200 && !/html/u.test(result.contentType)) {
      const parsed = parseRobots(result.body);
      return {
        ...base,
        parsed,
        sitemaps: parsed.sitemaps,
        crawlDelaySeconds: robotsCrawlDelaySeconds(parsed, PRODUCT_ROBOTS_TOKEN),
      };
    }
    return base;
  }

  /** Reads one URL. Always resolves; `error` is null on an HTTP answer, whatever its status. */
  async get(url, request = {}) {
    const accept =
      request.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
    const maxBytes = request.maxBytes ?? this.options.maxBytes;
    const started = Date.now();
    let current = url;
    let redirects = 0;
    let robots = { verdict: 'NOT_CHECKED', rule: null };
    for (;;) {
      let parsed;
      try {
        parsed = this.parse(current);
      } catch (error) {
        return {
          ...failure(url, error.code ?? 'BAD_URL', error.message),
          finalUrl: current,
          redirects,
          robots,
          ms: Date.now() - started,
        };
      }
      const hostKey = parsed.host;
      const earlier = this.hostBlocks.get(hostKey) ?? this.deadHosts.get(hostKey);
      if (earlier !== undefined) {
        return {
          ...failure(url, earlier.code, earlier.message),
          finalUrl: current,
          redirects,
          robots,
          ms: Date.now() - started,
        };
      }
      if (request.skipRobots !== true) {
        const info = await this.robotsFor(parsed);
        if (info.verdict === 'BLOCKED' || info.verdict === 'DISALLOWED_UNREACHABLE') {
          const code = info.verdict === 'BLOCKED' ? 'HOST_BLOCKED' : 'ROBOTS_UNREACHABLE';
          return {
            ...failure(url, code, `robots.txt answered ${info.status}`),
            status: info.status,
            finalUrl: current,
            redirects,
            robots: { verdict: info.verdict, rule: null },
            ms: Date.now() - started,
          };
        }
        const decision =
          info.verdict === 'UNAVAILABLE'
            ? { allowed: true, matchedRule: null }
            : robotsVerdict(info.parsed, PRODUCT_ROBOTS_TOKEN, parsed.pathname + parsed.search);
        robots = {
          verdict:
            info.verdict === 'UNAVAILABLE'
              ? 'UNAVAILABLE'
              : decision.allowed
                ? 'ALLOWED'
                : 'DISALLOWED',
          rule: decision.matchedRule,
        };
        if (!decision.allowed) {
          return {
            ...failure(url, 'ROBOTS_DISALLOWED', `robots.txt disallows ${parsed.pathname}`),
            finalUrl: current,
            redirects,
            robots,
            ms: Date.now() - started,
          };
        }
        const dead = this.deadHosts.get(hostKey);
        if (dead !== undefined) {
          return {
            ...failure(url, dead.code, dead.message),
            finalUrl: current,
            redirects,
            robots,
            ms: Date.now() - started,
          };
        }
      }
      const answer = await this.gate(hostKey, () => this.requestOnce(parsed, accept, maxBytes));
      if (answer.error !== undefined && answer.status === 0) {
        if (
          [
            'ENOTFOUND',
            'ECONNREFUSED',
            'EAI_AGAIN',
            'TIMEOUT',
            'ECONNRESET',
            'EHOSTUNREACH',
            'ENETUNREACH',
          ].includes(answer.error.code) ||
          /^(CERT|ERR_TLS|DEPTH|UNABLE|SELF_SIGNED)/u.test(answer.error.code ?? '')
        ) {
          this.deadHosts.set(hostKey, answer.error);
        }
        return {
          ...failure(url, answer.error.code, answer.error.message),
          finalUrl: current,
          redirects,
          robots,
          ms: Date.now() - started,
        };
      }
      if (answer.status === 429) {
        this.hostBlocks.set(hostKey, {
          code: 'HOST_BLOCKED',
          message: 'the host answered 429; probing of it stopped',
        });
      }
      if (REDIRECTS.has(answer.status) && answer.location !== '') {
        redirects += 1;
        if (redirects > this.options.maxRedirects) {
          return {
            ...failure(
              url,
              'TOO_MANY_REDIRECTS',
              `more than ${this.options.maxRedirects} redirects`,
            ),
            status: answer.status,
            finalUrl: current,
            redirects,
            robots,
            ms: Date.now() - started,
          };
        }
        try {
          current = new URL(answer.location, parsed).toString();
        } catch {
          return {
            ...failure(url, 'BAD_URL', 'redirect to an invalid address'),
            status: answer.status,
            finalUrl: current,
            redirects,
            robots,
            ms: Date.now() - started,
          };
        }
        continue;
      }
      return {
        url,
        finalUrl: current,
        status: answer.status,
        contentType: answer.contentType.split(';')[0].trim(),
        body: answer.body,
        bytes: answer.bytes,
        truncated: answer.truncated,
        bodySkipped: answer.bodySkipped === true,
        redirects,
        ms: Date.now() - started,
        robots,
        error: null,
        headers: answer.headers,
      };
    }
  }
}
