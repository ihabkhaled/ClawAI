# Skill — Verify the AUTO research loop live

**Use when**: you changed the planner, the crawl, narration, or anything on the
path from a chat message to web evidence.

**Governing rules**: [rules/50](../rules/50-agentic-research-loop-and-narration.md) ·
[rules/41](../rules/41-web-evidence-truthfulness.md) · [rules/49](../rules/49-qa-team-discipline-and-test-evidence.md)

---

## 1. Rebuild, don't restart, after a shared-package change

The dev images carry a BAKED `packages/` copy. A change to `@claw/shared-utilities`
or `@claw/shared-entitlements` is invisible until the image is rebuilt:

```bash
./scripts/claw.sh service:rebuild research-service
./scripts/claw.sh service:rebuild chat-service
docker exec claw-chat-service-1 ls /app/packages/shared-utilities/dist/url-detection   # must list files
```

## 2. The API lane — watch the stream, not just the status

```bash
TOK=...admin token...; TH=...new thread...
curl -skN -m 45 "https://claw.local/api/v1/chat-messages/stream/$TH" -H "Authorization: Bearer $TOK" > /tmp/sse.out &
curl -sk -X POST https://claw.local/api/v1/chat-messages -H "Authorization: Bearer $TOK" \
  -H 'Content-Type: application/json' \
  -d "{\"threadId\":\"$TH\",\"content\":\"read example.com and summarise it\",\"researchMode\":\"AUTO\"}"
```

Expect: POST 201 in milliseconds; `narration:planned`, `crawl_started`,
`crawl_progress` (each ONCE, not once per replica), `crawl_done`, then
`ai_thinking`; and the answer's `metadata.narration` holding the same lines,
including `ai_thought` (the planner's own reasoning).

Big-crawl check: ask it to "read the whole docs site https://docs.nestjs.com". Expect
`maxPages:200` on `crawl_started`, about 90 pages read, and in the chat log
`assemble: research evidence=N` followed by a `buildPromptString` budget that is
NOT 0. A budget of 0 means the evidence was fitted against `tokenBudget`, which
is wrong.

## 3. The browser lane — defeat the service worker FIRST

Dev chunk URLs are not content-hashed and the PWA service worker re-registers
itself, so the page silently runs yesterday's JavaScript. This cost an hour on
2026-09-19: the server served fresh code while the browser rendered none of it.

```js
const cdp = await page.context().newCDPSession(page);
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
await page.evaluate(async () => {
  for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  for (const k of await caches.keys()) await caches.delete(k);
});
```

Prove the code is current before trusting any result: fetch the chunk with
`cache: 'no-store'` and look for a string you just added.

Then send a message and sample `[data-testid="narration-log"]` every ~300 ms:
`LIVE:n` rising while the turn runs, then `stored:n` on the answer. Reload the
page: the stored log must still be there, collapsed, above a separate answer.
Page-by-page `crawl_progress` stays live and is not appended as a persisted
narration item; the saved log should contain milestones and a final crawl count,
not one entry per fetched page.

## 3a. The language lane

Every line of the work log is in the app's language and the answer in the newest message's
([ADR-323](../docs/13-adr/adr-323-the-work-log-speaks-the-apps-language-the-answer-the-messages.md)). One language proves nothing: the fault shows after a change of language.

1. Send `Accept-Language: <app locale>` with the message, as the page does.
2. Per app locale try: a question in the same language; a question in another one; two turns in language A, then one in
   language B; a name or number alone ("iphone 18"); a request that names a language; a small file.
3. Write the expected language of the log and of the answer first, then read `metadata.narration[].text` and the answer.
4. Count the lines left out: `harness: ... its line is left out` in the chat-service log. Many of them mean the prompt is
   not followed, not that the turn is fine.

## 3b. The page-read line (ADR-121 addendum 2)

With a sidecar profile enabled and a page the plain fetch cannot read, the log must contain
"Read <host> via <tier> after <tier> was blocked" and the Show-sources dialog a "Read via" chip
per fetched source. With every tier plain-served there is no such line (that is correct, not
a bug); a cached page has no chip. Check the API too: `metadata.research.bundle.items[].fetch`.

## 4. The plan gate

As a user whose plan lacks research, a message with a URL must produce no
research at all (`research=NONE` in the chat log) — not a 403.

## 5. GitHub repository evidence (ADR-192)

Start a crawl from `https://github.com/<owner>/<repo>`. Verify candidates and
followed links stay under that repository path, while README/tree pages can
still be fetched through `FetchService`. Check that sibling repositories and
GitHub marketing pages are excluded. The answer must not claim a full clone or
that every file was inspected; use cited fetched paths as the coverage evidence.
