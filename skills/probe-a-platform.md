---
name: probe-a-platform
summary: Probe sites politely and record what can really be read per URL and method, with the verdict table; the harness behind the Deep research catalogue.
task_keywords:
  [
    probe,
    catalogue,
    catalog,
    platform,
    site,
    verdict,
    READ_LIVE,
    BLOCKED,
    robots,
    feed,
    wordpress,
    discourse,
    deep research,
  ]
applies_to: [scripts/qa/deep-research-catalog, apps/claw-research-service]
required_rules: [08-security-rules, 21-security-and-secrets, 34-gate-economy-and-machine-resources]
required_context: []
affected_workspaces: []
required_tests: [tools/__tests__/deep-research-probe-*.test.mjs]
required_docs: [scripts/qa/deep-research-catalog/README.md]
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix
---

# Skill: Probe a platform

Use when a site must be tested before it is trusted as a research source, when the catalogue changes, or when a fix to
a reader must be proven. The tool is `scripts/qa/deep-research-catalog/` (read its `README.md` for every flag).
It never needs a key. It reads public pages only, as the product's own bot (`ClawAI-ResearchBot/1.0`).

## Steps

1. **Make the list.** `node scripts/qa/deep-research-catalog/seed-to-sites.mjs <CATALOG-SEED.md> <sites.json>` writes the
   sites file. Always write it, and every output folder, inside a git-ignored folder (`.clawai-lab/`).
2. **Start small.** Probe 20 varied sites first (`--only a.com,b.org`), then twice into two folders, then
   `node scripts/qa/deep-research-catalog/compare.mjs <a> <b>`. Do not widen the run while verdicts differ.
3. **Run through the queue.** `npm run slice:queue -- node scripts/qa/deep-research-catalog/probe.mjs --sites ... --out ...`.
   One request at a time per host, `--concurrency` in flight over all hosts. A stop (Ctrl-C) is safe: run the same
   command again and finished sites are skipped.
4. **Read the verdict, not the log.** `summary.md` lists every site: `READ_LIVE`, `READ_FEED`, `READ_API`,
   `METADATA_ONLY`, `ARCHIVED`, `SNIPPET_ONLY`, `BLOCKED` (reason) or `DEAD` (reason). "Works" means real text for at least 2
   of the 3 URLs (home or listing, one article or post, one search or tag page). A block is a valid result.
5. **Optional methods.** M2 (the product's fetch route) needs `--fetch-api`, the NAME of an environment variable that holds the
   service token, and `--fetch-user-id`. M5 (can the site be found) needs `--search-config`. Without them the run says
   "skipped" and why in `summary.md`. Keys are read from the environment by name and never written down.
6. **Report only what is public.** A report may go to `docs/qa-evidence/` only if it holds nothing but public site names, verdicts
   and route codes. Anything else stays in the git-ignored folder.

## Do not

- Retry, rotate an address, change the bot name, or try another route to get past a block. A block is the answer.
- Probe an address that is not on the public internet: the tool refuses them, and a test must not weaken that.
- Run it against the production server's own address or as a security test. It is a polite read, not a pentest.
- Put page text, cookies, tokens or a vendor key in a row, a report, a fixture or a commit.
- Edit the scripts while a run reads them.

## When a verdict is wrong

Fix it as its own small slice: add a fixture to `tools/__tests__/deep-research-probe-*.test.mjs` that reproduces the
site's shape, then change the reader. A site-specific rule belongs in the product's adapter
([add-a-platform-adapter.md](add-a-platform-adapter.md)), not in the probe.
