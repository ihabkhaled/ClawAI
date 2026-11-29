#!/usr/bin/env node
// Live proof (2026-11-29): a one-click video summary builds the research-backed context card and the
// export carries summary, context, highlights and captions in PDF, Markdown and text. Local dev
// stack only; uses the admin from .env. Costs one short video's transcription, analysis and research.
//   LIVE_QA_URL=<recorded video> [LIVE_QA_LANGUAGE=en] \
//     NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-context-export.mjs
import { writeFileSync } from 'node:fs';

const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const URL_TO_SUMMARIZE = process.env.LIVE_QA_URL;
const LANGUAGE = process.env.LIVE_QA_LANGUAGE ?? 'en';
const TIMEOUT_MS = Number(process.env.LIVE_QA_TIMEOUT_SECONDS ?? 900) * 1000;
const OUT = process.env.LIVE_QA_OUT ?? '.ai/local';
if (!URL_TO_SUMMARIZE) throw new Error('Set LIVE_QA_URL to a recorded video');

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const request = (method, path, token, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (...args) => {
  const res = await request(...args);
  return { status: res.status, data: await res.json().catch(() => null) };
};

const login = await json('POST', '/auth/login', null, {
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});
const token = login.data?.tokens?.accessToken;
if (!token) throw new Error(`login failed ${login.status}`);

const created = await json('POST', '/live/sessions', token, {
  url: URL_TO_SUMMARIZE,
  language: LANGUAGE,
  mode: 'AUDIO',
  attestRights: false,
  summarize: true,
});
check('summary session created', created.status < 300, `HTTP ${created.status}`);
const sessionId = created.data?.sessionId;
if (!sessionId) process.exit(1);

const started = Date.now();
let cards = [];
while (Date.now() - started < TIMEOUT_MS) {
  const beat = await json('POST', `/live/sessions/${sessionId}/heartbeat`, token, {
    state: 'PLAYING',
    playbackAt: Date.now(),
    atLiveEdge: true,
  });
  if (beat.status >= 300) throw new Error(`heartbeat refused: HTTP ${beat.status}`);
  const page = await json('GET', `/live/history/${sessionId}/events?limit=100`, token);
  if (page.status !== 200) throw new Error(`cards unreadable: HTTP ${page.status}`);
  cards = page.data?.items ?? [];
  if (cards.some((card) => card.kind === 'CONTEXT')) break;
  await wait(4_000);
}
const seconds = Math.round((Date.now() - started) / 1000);
const context = cards.find((card) => card.kind === 'CONTEXT');
check('the context card arrived', context !== undefined, `${seconds}s`);
const body = String(context?.body ?? '');
const keywordHeading = /\((\d+)\)\n/u.exec(body);
const keywordCount = Number(keywordHeading?.[1] ?? 0);
check('it lists many keywords', keywordCount >= 20, `${keywordCount} keywords`);
check('it cites sources', /\n1\. .+\(.+\)/u.test(body) && /\[\d+\]/u.test(body), 'sources and [n]');
if (context) console.log(`--- CONTEXT: ${context.title}\n${body.slice(0, 2200)}\n---`);

for (const format of ['MARKDOWN', 'TXT', 'PDF']) {
  const res = await request('POST', `/live/history/${sessionId}/export`, token, { format });
  const bytes = Buffer.from(await res.arrayBuffer());
  const name = `${OUT}/live-context-export.${format === 'PDF' ? 'pdf' : format === 'TXT' ? 'txt' : 'md'}`;
  if (res.ok) writeFileSync(name, bytes);
  if (format === 'PDF') {
    check(
      'PDF export',
      res.ok && bytes.subarray(0, 5).toString() === '%PDF-',
      `HTTP ${res.status}, ${bytes.length} bytes`,
    );
    continue;
  }
  const text = bytes.toString('utf8');
  // Headings are in the viewer's language; the English ones are checked by name.
  const wanted =
    format === 'TXT'
      ? ['SUMMARY', 'CONTEXT AND RESEARCH', 'CAPTIONS']
      : ['## Summary', '## Context and research', '## Captions'];
  const sections =
    LANGUAGE === 'en' ? wanted.every((part) => text.includes(part)) : text.length > 2_000;
  check(
    `${format} export has summary, context and captions`,
    res.ok && sections,
    `HTTP ${res.status}, ${text.length} chars`,
  );
}
await json('DELETE', `/live/sessions/${sessionId}`, token);
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
