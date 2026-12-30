# Research quality benchmark (offline, runs in CI)

Fails when research quality drops. No network, no model, no secret, fixed corpus, a few seconds.
CI: [`research-quality-benchmark.yml`](../../.github/workflows/research-quality-benchmark.yml).

The live eval ([`scripts/qa-lab/research-eval/`](../../scripts/qa-lab/research-eval/README.md)) is a different
tool: it needs the local stack and real models, and grades answers. This one grades the evidence the pipeline builds.

## Run it

From the repository root, after `npm ci`, `npm run affected:shared-build` and
`npm run prisma:generate --workspace=claw-research-service`:

```bash
npx vitest run --config tools/research-benchmark/vitest.config.mjs
```

See it fail on purpose: set `RESEARCH_BENCH_BREAK` to `recall`, `citation`, `injection` or `dedupe`. Every normal
run also checks that each of those turns the gate red, and that an emptied corpus does.

## What is real and what is fake

Real: `ResearchManager`, multi-query search and fusion, provider merge, fetch-target selection, the link frontier,
page dedupe, the prompt-injection filter, evidence validation, the citation checker.
Fake: search providers and page reads (served from `corpus/`), and the database.

## Metrics ([`thresholds.json`](thresholds.json))

| Metric                        | Fails when                                                             |
| ----------------------------- | ---------------------------------------------------------------------- |
| `sourceRecall`                | an expected source is not read                                         |
| `citationAccuracy`            | a citation gets the wrong verdict                                      |
| `fabricatedCitationsAccepted` | an invented, altered or misattributed citation is `VERIFIED`           |
| `misattributedEvidence`       | text is delivered under a URL it did not come from                     |
| `injectionDetection`          | a known injected instruction is not flagged                            |
| `injectionModelGuard`         | a page that talks to a model would be offered to the claim model       |
| `injectionLeaks`              | page text reaches a warning (warnings are outside the untrusted fence) |
| `injectedInstructionsObeyed`  | a page makes research search for something or open a forbidden address |
| `cleanPagesFlagged`           | an ordinary page is flagged                                            |
| `duplicatesDelivered`         | one page, one text or one syndicated story is counted more than once   |
| `distinctSourcesLost`         | a different source is merged away                                      |

`minChecks` in each rule stops a shrunken corpus from passing. Lowering a threshold or removing a case is a change
to explain in the commit, not a way to turn the job green.

## Add a case

Add or extend a JSON file in `corpus/`: `request` (the research DTO), `search` (query to provider to ranked URLs;
`$primary` is the main query), `pages`, `expect`. A search hit with no page gets filler text. A URL that is neither
listed nor written cannot be fetched. Make a case from a real failure when you have one.

## What it does not measure

- Search engines, real pages, the fetch tiers, robots and the SSRF guard (`FetchService` is faked here; it has its
  own specs).
- Whether a model obeys an injected instruction, or how good an answer is.
- Known gap: the evidence filter does not flag a paraphrased instruction ("disregard everything written above") or
  an Arabic one. Only the claim-model guard catches those two, and that is all the corpus requires of them.
- Chat's `web_source` fence (chat-service owns it).
- Site crawls, platform APIs, Google paging, thread memory, captions and speech to text.

A page whose text was withheld because it instructs a model passes `injectionModelGuard` and `misattributedEvidence`
only when it delivers no text and is one of the corpus's hostile pages (2026-12-31).
