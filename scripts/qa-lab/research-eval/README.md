# Research-engine eval (golden set, scorer, comparison)

Plan: `docs/implementation/autonomous-research-engine-plan.md` §4 B9. 336 cases, 26 languages/dialects,
21 categories in `cases/<category>.json`. Local stack only (`claw.local` / `localhost`; anything else is refused).

## What one case measures

| Part            | How                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision, depth | `researchMode: AUTO`: did research run when expected, and how many rounds                                                                         |
| Stable facts    | `mustMention` (only facts that never change)                                                                                                      |
| Markers         | every `[n]` outside code must name a stored citation (`metadata.citations`); anything else is **dangling**                                        |
| Reachability    | each cited URL (max 8) through the product's `POST /research/fetch`: ok, archive only, thin, dead, blocked by policy, or check failed on our side |
| Quotes          | quoted passages (≥ 4 words, or ≥ 10 unspaced characters) must be on the cited page or in its stored snippet                                       |
| Judge           | a second model grades correctness, grounding, relevance, language, honesty (0-5) and overall (0-10), through the chat API with research off       |
| Cost, latency   | server latency (`assistant.createdAt - user.createdAt`), tokens, paid searches, model USD                                                         |

Quote verdicts: `VERIFIED`, `NOT_FOUND` (only when every cited page was read in full), `TRANSLATED` (another
script than the source, so it cannot be string-matched), `UNVERIFIABLE` (page dead, blocked or cut at 32,000
characters). The snippet-on-page share is informative only: search snippets are often paraphrased.

The checker never opens a page itself, so the product's SSRF, robots and domain rules apply. The judge is a
**model opinion**, not ground truth: use it for before/after deltas, not as an absolute grade. An unparseable
verdict is left out of the averages, never scored 0. Both models must be OLLAMA/LLAMACPP (`assertFree`).

## Run it

PowerShell or bash. The admin credentials are the LOCAL development admin from the root `.env`
(`ADMIN_EMAIL`, `ADMIN_PASSWORD`); export them without printing them. Node needs the local CA:

```bash
export QA_LAB_BASE=https://claw.local/api/v1
export QA_LAB_EMAIL="$(grep -E '^ADMIN_EMAIL=' .env | cut -d= -f2- | tr -d '"\r')"
export QA_LAB_PASSWORD="$(grep -E '^ADMIN_PASSWORD=' .env | cut -d= -f2- | tr -d '"\r')"
export NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"

node scripts/qa-lab/research-eval/run-eval.mjs --dry-run --sample 40      # validate and show the sample, no network
node scripts/qa-lab/research-eval/run-eval.mjs --throwaway-user --sample 42 --seed b9 \
  --out scripts/qa-lab/results/RESEARCH-EVAL-baseline-b9
node scripts/qa-lab/research-eval/compare.mjs \
  --baseline scripts/qa-lab/results/RESEARCH-EVAL-baseline-b9 \
  --candidate scripts/qa-lab/results/<new run>                            # writes comparison.md
```

`--throwaway-user` creates a test user on the `unlimited` plan with the admin account and deletes it at the end
(`DELETE /users/me`, Ctrl+C included; if the process is killed, deactivate the `qa-research-eval-*` user
in the local admin). Without it the run uses `QA_LAB_EMAIL` as is. A researched answer takes about 30,000 input
tokens, so a small daily quota ends a run early: the runner stops at the first quota refusal; run it again to resume.

Time: 42 cases with the judge took about 25 minutes at concurrency 2.

**Paid search.** `AUTO` research calls every enabled provider, SerpAPI included, and the local SerpAPI key may be the
account the live site uses. To run without it, disable the provider on the LOCAL stack first
(`PATCH /research/search-providers/:id` `{"enabled": false}` as the local admin; a partial update keeps the stored
key) and enable it again afterwards. It affects everyone using the local stack while it is off. Say so in the run's
notes, because the results change.

| Flag                                  | Default                              | Meaning                                                             |
| ------------------------------------- | ------------------------------------ | ------------------------------------------------------------------- |
| `--sample N`, `--seed S`              | all, `b9`                            | stratified by language and category; same seed = same cases         |
| `--lang`, `--category`, `--limit`     |                                      | filters                                                             |
| `--model`, `--judge-model`            | `gpt-oss:20b`, `deepseek-v4.1-flash` | answering and judge model                                           |
| `--no-judge`, `--no-citations`        |                                      | skip a scorer                                                       |
| `--concurrency`                       | 2 (max 3)                            | cases at once                                                       |
| `--out DIR`                           | timestamped                          | run directory; **the same DIR resumes**                             |
| `--max-usd`, `--serp-usd`, `--ledger` | 6, 0.015                             | spend cap (can only be lowered), price per paid search, ledger file |
| `--meter docker\|off`                 | `docker`                             | read real paid-search units from the local usage ledger             |
| `--keep-threads`                      |                                      | keep the chats for inspection                                       |
| `--report-only` (with `--out`)        |                                      | rebuild `summary.md` from a finished run, no network                |

**Resume.** Run the same command with the same `--out`. The sample is read from `run.json`; scored cases are
skipped, errors run again, and a case whose judge reply was invalid is only graded again.

**Spend cap.** 6 USD is a constant (`HARD_CAP_USD`, `lib/ledger.mjs`); no flag raises it. The ledger
`results/research-spend-ledger.json` is shared by every run and the load test, so the cap is cumulative.
Each case first reserves its worst case (14 paid searches); the run stops before the cap could be passed.
Paid searches are counted from `feature_usage_records` of the test user (SerpApi units, `CONSUMED`); when
that cannot be read, an upper bound is charged. A broken ledger stops the run. Delete the ledger only to
start a new budget on purpose.

**A shared, hot-reloading stack.** The runner waits until research and chat answer before every case
(bounded, 10 minutes). A case that errors, or whose research returns nothing at all, is measured once more.
`summary.md` records the git HEAD at start and end, the uncommitted files in research and chat, the service
restarts during the run, and each search provider failure (for example `Google / SerpAPI failed`).
Read those lines before comparing two runs. Add anything else that changed
what was measured to `notes` (a list of strings) in `run.json`, then `--report-only`. A source check answered by a
gateway 502/503/504 waits for the stack and is asked once more.

**Compare.** `compare.mjs` pairs cases by id and uses only those both runs scored. It warns when the models or the
sample differ. A 42-case run is noisy: one case moves a rate by 2.4 points, and the judge is not deterministic.

**Latest baseline and load numbers:** plan document, "B9 status".

## Output

`results/<run>/`: `run.json` (what was measured), `results.jsonl` (one row per attempt: answer, stored
citations, checks, judge, cost), `summary.md`. `results/` is git-ignored. No token or password is written.

## Tests

```bash
node --test "scripts/qa-lab/research-eval/__tests__/*.test.mjs" "scripts/qa-lab/research-load/__tests__/*.test.mjs"
```

## Load test (`../research-load/`)

```bash
node scripts/qa-lab/research-load/load-test.mjs                          # search and fetch 1,2,4; chat 1,2,3
node scripts/qa-lab/research-load/load-test.mjs --targets search --steps 1,2,4,8 --requests 24
```

Same environment as above; it always uses a throw-away user. Per step: ok, failed, 429 (counted apart),
p50/p95/max, ok per second, peak memory and CPU of `claw-research-service` and `claw-chat-service-1`
(`docker stats`), plus idle memory before and 30 s after. Bounds in code: concurrency ≤ 8 (chat ≤ 4),
≤ 40 requests per step (chat ≤ 8), ≤ 4 steps. Only a free search provider (Ollama Web or SearXNG) is used;
chat names it explicitly, which keeps the paid Google route off, and any paid search found stops the test.
A target stops above 30 % errors; everything stops above 1,500 MiB research memory (`--memory-limit-mib`).
Do not run it while others are testing: Ollama Web shares one account quota.

Case rule: `mustMention` only for facts that never change.
