# Performance lab report

Status: **adopted.** The owner approved the merge on 2026-12-16, after the experiment ended
([ADR-306](docs/13-adr/adr-306-oxlint-shared-test-processes-and-one-check-per-job.md)). Everything below is the report as it
stood when the experiment closed, with nothing merged or deployed.

Branch `experiment/native-toolchain-performance`, compared with untouched `main` at `6f4e3c21c` (v1.300.3).
Measured on 2026-12-16.

## 1. Result

| What                                | Before               | After               | Speedup   |
| ----------------------------------- | -------------------- | ------------------- | --------- |
| Full GitHub check, start to finish  | 837 s (about 14 min) | 299 s (about 5 min) | 2.8x      |
| Lint for every workspace, no cache  | 201 s                | 52 s                | 3.8x      |
| Unit tests for every workspace      | 411 s                | 205 s               | 2.0x      |
| Frontend unit tests (14,838 tests)  | 169 s                | 52 s                | 3.2x      |
| All local checks, one after another | 1,289 s              | 668 s               | 1.9x      |
| CPU time for those local checks     | 11,911 s             | 3,811 s             | 3.1x less |

Typecheck did not get faster, because `main` already used the native TypeScript 7 compiler. A cold frontend build did
not change either.

- Every workspace keeps the same number of passing tests, the same coverage floors and the same lint rules.
- The main cost is memory: a full local frontend test run now peaks at about 15.5 GB instead of 3.8 GB on 16 threads.
- Linting again with nothing changed is slower in most workspaces (23), and for the whole-repository gate 18.5 s became
  25.9 s, because Oxlint keeps no cache. The warm total below still falls, because live-service and plugin-service were
  slow to lint even with a cache.

### Consolidated local totals

Sum of the per-workspace medians, one workspace at a time.

| Workspace | Operation        | Before | After  | Improvement % | Speedup | Status | CPU before → after |
| --------- | ---------------- | ------ | ------ | ------------- | ------- | ------ | ------------------ |
| All (32)  | Lint, cold       | 201 s  | 52.2 s | 74%           | 3.84x   | Faster | 1083 → 204 s       |
| All (32)  | Lint, warm       | 60.4 s | 51.7 s | 14%           | 1.17x   | Faster | 244 → 204 s        |
| All (32)  | Typecheck, cold  | 34.1 s | 33.9 s | 0%            | 1.00x   | Same   | 132 → 132 s        |
| All (32)  | Typecheck, warm  | 14.6 s | 14.2 s | 3%            | 1.03x   | Same   | 55.4 → 55.4 s      |
| All (32)  | Unit tests, cold | 411 s  | 205 s  | 50%           | 2.01x   | Faster | 4708 → 1335 s      |
| All (32)  | Unit tests, warm | 411 s  | 191 s  | 54%           | 2.16x   | Faster | 4739 → 1331 s      |
| All (32)  | Coverage         | 521 s  | 263 s  | 49%           | 1.98x   | Faster | 5712 → 1873 s      |
| All (32)  | Build            | 123 s  | 114 s  | 7%            | 1.08x   | Faster | 276 → 266 s        |
| All (32)  | Total, cold      | 1289 s | 668 s  | 48%           | 1.93x   | Faster | 11911 → 3811 s     |
| All (32)  | Total, warm      | 486 s  | 257 s  | 47%           | 1.90x   | Faster | 5038 → 1590 s      |

### Consolidated GitHub Actions totals

Median of four full runs on `main` against three full runs of the final code on the branch.

| Workspace        | Operation                         | Before | After  | Improvement % | Speedup | Status |
| ---------------- | --------------------------------- | ------ | ------ | ------------- | ------- | ------ |
| Whole repository | Whole CI run, start to finish     | 837 s  | 299 s  | 64%           | 2.80x   | Faster |
| Whole repository | Setup                             | 63 s   | 68 s   | -8%           | 0.93x   | Slower |
| Whole repository | Lint + typecheck, machine time    | 986 s  | 201 s  | 80%           | 4.90x   | Faster |
| Whole repository | Build, machine time               | 999 s  | 204 s  | 80%           | 4.89x   | Faster |
| Whole repository | Tests with coverage, machine time | 2691 s | 1733 s | 36%           | 1.55x   | Faster |
| Whole repository | CodeQL, slowest job               | 831 s  | 240 s  | 71%           | 3.46x   | Faster |
| Whole repository | CodeQL, machine time              | 831 s  | 823 s  | 1%            | 1.01x   | Same   |
| Whole repository | Policy                            | 148 s  | 167 s  | -13%          | 0.89x   | Slower |
| Whole repository | All jobs, machine time            | 5853 s | 3353 s | 43%           | 1.75x   | Faster |

Both sides checked every workspace and skipped the same two jobs. Three earlier runs of the branch also built and
scanned all 24 container images, because the first push of a branch counts every Dockerfile as changed. Even with
that extra work they took 394, 398 and 351 s.

## 2. How it was measured

| Item           | Value                                                                                |
| -------------- | ------------------------------------------------------------------------------------ |
| Local machine  | Intel Core i7-14700KF; a Linux container pinned to 16 threads with a 30 GB limit     |
| Software       | Node 24, Vitest 5.1.2, TypeScript 7.0.2, Oxlint 1.98.0 with oxlint-tsgolint 7.0.2009 |
| Before         | A clean clone of `main` at `6f4e3c21c`                                               |
| After          | The experiment branch, same container, same dependencies                             |
| Local runs     | Three per cell, before and after taking turns; the tables show medians               |
| Cold           | The tool's own cache is deleted first                                                |
| Warm           | The same command straight after                                                      |
| CPU and memory | Read from a separate Linux control group for each command, so child processes count  |
| GitHub before  | Full runs 49780082243, 49560424346, 49188299590 and 49170926121 on `main`            |
| GitHub after   | Run 49878829602, attempts 1, 2 and 3, commit `29115692b`                             |

Scope: 8 packages and 24 applications. `apps/claw-coding-agent` is a separate repository and was not touched.

## 3. What changed

| Area           | Before                                                  | After                                                                                      |
| -------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Lint           | ESLint with type information                            | Oxlint with native type-aware linting; the architecture and security plugins run inside it |
| Typecheck      | TypeScript 7 native                                     | The same; nothing to gain                                                                  |
| Service builds | TypeScript 7, then a second program to fix import paths | One process does both; output is byte-identical                                            |
| Service tests  | A new process for each test file                        | Processes are shared, with a clean-up step between files                                   |
| Frontend tests | A new process and browser window for each file          | Shared process, still a new browser window for each file                                   |
| Frontend build | Cache deleted before each build                         | Compiler cache kept                                                                        |
| Git hooks      | One git process for each file read                      | Files read in one batch                                                                    |
| GitHub Actions | 110 jobs; lint and typecheck shared a job per workspace | 55 jobs; one kind of check per job                                                         |

Nine small test suites gained nothing from shared processes, so they keep their old setup: shared-auth,
shared-constants, shared-entitlements, shared-types, health, client-logs, server-logs, ollama and file-generation. Three
more were never changed: shared-settings, shared-settings-nest and security-watchdog. The tables mark these
"Unchanged setup" and use the same measurement on both sides.

### How GitHub checks are separated now

- One job proves one thing, so a failed check does not stop or hide another one.
- Required checks are listed in `CI success`, which names every failure. Advisory checks (`policy`, `osv-scan`) are in
  their own jobs, and nothing waits for them.
- Inside `policy`, every check runs even if the one before it failed.
- CodeQL is four jobs. A required check proves that together they scan the same files as one full scan.

## 4. Local results by workspace

"Same" means within 5%. Many of these commands take about a second, so small percentages there are noise.

### Lint, cold

| Workspace                      | Operation  | Before | After  | Improvement % | Speedup | Status | CPU before → after | Peak memory before → after |
| ------------------------------ | ---------- | ------ | ------ | ------------- | ------- | ------ | ------------------ | -------------------------- |
| @claw/shared-auth              | Lint, cold | 3.1 s  | 1.2 s  | 63%           | 2.68x   | Faster | 14.5 → 3.2 s       | 1841 → 626 MB              |
| @claw/shared-constants         | Lint, cold | 1.9 s  | 0.8 s  | 59%           | 2.41x   | Faster | 9.1 → 1.8 s        | 1454 → 415 MB              |
| @claw/shared-entitlements      | Lint, cold | 2.3 s  | 0.8 s  | 64%           | 2.75x   | Faster | 11.7 → 2.2 s       | 1621 → 510 MB              |
| @claw/shared-rabbitmq          | Lint, cold | 1.4 s  | 0.7 s  | 45%           | 1.82x   | Faster | 2.4 → 1.8 s        | 355 → 408 MB               |
| @claw/shared-settings          | Lint, cold | 2.2 s  | 0.8 s  | 61%           | 2.56x   | Faster | 3.9 → 2.2 s        | 494 → 467 MB               |
| @claw/shared-settings-nest     | Lint, cold | 2.4 s  | 0.9 s  | 62%           | 2.61x   | Faster | 4.4 → 3.1 s        | 528 → 580 MB               |
| @claw/shared-types             | Lint, cold | 2.0 s  | 0.9 s  | 56%           | 2.28x   | Faster | 3.4 → 2.0 s        | 491 → 459 MB               |
| @claw/shared-utilities         | Lint, cold | 3.9 s  | 1.3 s  | 68%           | 3.09x   | Faster | 6.8 → 3.5 s        | 681 → 574 MB               |
| claw-agent-service             | Lint, cold | 6.2 s  | 1.4 s  | 78%           | 4.47x   | Faster | 36.9 → 6.5 s       | 3484 → 1114 MB             |
| claw-audit-service             | Lint, cold | 5.4 s  | 2.2 s  | 60%           | 2.49x   | Faster | 31.4 → 10.2 s      | 3118 → 1740 MB             |
| claw-auth-service              | Lint, cold | 10.8 s | 2.0 s  | 82%           | 5.48x   | Faster | 65.3 → 10.0 s      | 4434 → 1567 MB             |
| claw-chat-service              | Lint, cold | 15.4 s | 3.1 s  | 80%           | 5.00x   | Faster | 88.8 → 14.6 s      | 5738 → 1906 MB             |
| claw-client-logs-service       | Lint, cold | 4.3 s  | 1.7 s  | 60%           | 2.48x   | Faster | 22.9 → 7.7 s       | 2483 → 1300 MB             |
| claw-connector-service         | Lint, cold | 5.0 s  | 1.4 s  | 73%           | 3.66x   | Faster | 28.6 → 5.5 s       | 2950 → 937 MB              |
| claw-file-generation-service   | Lint, cold | 4.2 s  | 1.3 s  | 69%           | 3.21x   | Faster | 23.6 → 4.8 s       | 2566 → 802 MB              |
| claw-file-service              | Lint, cold | 7.1 s  | 1.7 s  | 77%           | 4.26x   | Faster | 40.9 → 7.6 s       | 3637 → 1175 MB             |
| claw-frontend                  | Lint, cold | 22.5 s | 6.0 s  | 73%           | 3.73x   | Faster | 117 → 12.0 s       | 4075 → 2037 MB             |
| claw-health-service            | Lint, cold | 3.3 s  | 1.2 s  | 65%           | 2.85x   | Faster | 17.0 → 3.6 s       | 1994 → 667 MB              |
| claw-image-service             | Lint, cold | 5.1 s  | 1.5 s  | 71%           | 3.48x   | Faster | 28.7 → 6.1 s       | 2937 → 941 MB              |
| claw-live-service              | Lint, cold | 16.3 s | 2.7 s  | 83%           | 5.92x   | Faster | 91.7 → 14.9 s      | 6443 → 2297 MB             |
| claw-llamacpp-service          | Lint, cold | 4.5 s  | 1.1 s  | 75%           | 4.00x   | Faster | 23.9 → 4.3 s       | 2452 → 746 MB              |
| claw-memory-service            | Lint, cold | 5.0 s  | 1.3 s  | 74%           | 3.88x   | Faster | 27.3 → 5.4 s       | 2867 → 887 MB              |
| claw-ollama-service            | Lint, cold | 5.2 s  | 1.4 s  | 74%           | 3.81x   | Faster | 29.6 → 6.1 s       | 2916 → 956 MB              |
| claw-payment-service           | Lint, cold | 6.7 s  | 1.6 s  | 76%           | 4.24x   | Faster | 38.5 → 7.2 s       | 3455 → 1105 MB             |
| claw-plugin-service            | Lint, cold | 6.7 s  | 1.6 s  | 77%           | 4.28x   | Faster | 38.8 → 6.8 s       | 3249 → 1007 MB             |
| claw-research-service          | Lint, cold | 9.3 s  | 2.2 s  | 76%           | 4.14x   | Faster | 55.4 → 9.3 s       | 4295 → 1322 MB             |
| claw-routing-service           | Lint, cold | 8.0 s  | 1.8 s  | 78%           | 4.49x   | Faster | 47.2 → 8.8 s       | 4053 → 1213 MB             |
| claw-security-watchdog         | Lint, cold | 6.3 s  | 1.8 s  | 72%           | 3.53x   | Faster | 36.0 → 5.8 s       | 2889 → 798 MB              |
| claw-server-logs-service       | Lint, cold | 4.6 s  | 1.6 s  | 66%           | 2.95x   | Faster | 24.4 → 7.1 s       | 2475 → 1360 MB             |
| claw-thread-generation-service | Lint, cold | 5.9 s  | 1.3 s  | 77%           | 4.39x   | Faster | 34.2 → 5.9 s       | 2948 → 920 MB              |
| claw-threads-service           | Lint, cold | 6.2 s  | 1.4 s  | 77%           | 4.32x   | Faster | 36.2 → 6.3 s       | 3115 → 975 MB              |
| claw-workspace-service         | Lint, cold | 7.5 s  | 1.6 s  | 79%           | 4.79x   | Faster | 42.6 → 7.3 s       | 3620 → 1143 MB             |
| **All, one after another**     | Lint, cold | 201 s  | 52.2 s | 74%           | 3.84x   | Faster | 1083 → 204 s       | 6443 → 2297 MB (largest)   |

### Lint, warm

| Workspace                      | Operation  | Before | After  | Improvement % | Speedup | Status | CPU before → after | Peak memory before → after |
| ------------------------------ | ---------- | ------ | ------ | ------------- | ------- | ------ | ------------------ | -------------------------- |
| @claw/shared-auth              | Lint, warm | 1.0 s  | 1.1 s  | -15%          | 0.87x   | Slower | 3.1 → 3.2 s        | 748 → 628 MB               |
| @claw/shared-constants         | Lint, warm | 1.1 s  | 0.8 s  | 27%           | 1.36x   | Faster | 3.3 → 1.7 s        | 756 → 422 MB               |
| @claw/shared-entitlements      | Lint, warm | 1.0 s  | 0.8 s  | 17%           | 1.20x   | Faster | 3.2 → 2.2 s        | 749 → 506 MB               |
| @claw/shared-rabbitmq          | Lint, warm | 0.5 s  | 0.7 s  | -48%          | 0.68x   | Slower | 0.7 → 1.7 s        | 186 → 406 MB               |
| @claw/shared-settings          | Lint, warm | 0.6 s  | 0.9 s  | -52%          | 0.66x   | Slower | 0.7 → 2.3 s        | 186 → 460 MB               |
| @claw/shared-settings-nest     | Lint, warm | 0.6 s  | 0.9 s  | -52%          | 0.66x   | Slower | 0.8 → 3.0 s        | 185 → 587 MB               |
| @claw/shared-types             | Lint, warm | 0.5 s  | 0.9 s  | -68%          | 0.60x   | Slower | 0.7 → 2.0 s        | 188 → 461 MB               |
| @claw/shared-utilities         | Lint, warm | 0.6 s  | 1.2 s  | -86%          | 0.54x   | Slower | 0.8 → 3.3 s        | 192 → 574 MB               |
| claw-agent-service             | Lint, warm | 1.2 s  | 1.4 s  | -14%          | 0.87x   | Slower | 3.8 → 6.8 s        | 834 → 1113 MB              |
| claw-audit-service             | Lint, warm | 1.1 s  | 2.2 s  | -92%          | 0.52x   | Slower | 3.6 → 10.6 s       | 809 → 1691 MB              |
| claw-auth-service              | Lint, warm | 1.7 s  | 1.8 s  | -8%           | 0.93x   | Slower | 5.3 → 9.1 s        | 836 → 1575 MB              |
| claw-chat-service              | Lint, warm | 1.5 s  | 2.9 s  | -96%          | 0.51x   | Slower | 4.6 → 13.8 s       | 831 → 1936 MB              |
| claw-client-logs-service       | Lint, warm | 1.0 s  | 1.8 s  | -69%          | 0.59x   | Slower | 3.3 → 7.8 s        | 809 → 1297 MB              |
| claw-connector-service         | Lint, warm | 1.1 s  | 1.4 s  | -21%          | 0.83x   | Slower | 3.7 → 5.7 s        | 812 → 933 MB               |
| claw-file-generation-service   | Lint, warm | 1.2 s  | 1.1 s  | 7%            | 1.08x   | Faster | 3.9 → 4.1 s        | 810 → 802 MB               |
| claw-file-service              | Lint, warm | 1.3 s  | 1.6 s  | -23%          | 0.82x   | Slower | 4.2 → 7.3 s        | 824 → 1192 MB              |
| claw-frontend                  | Lint, warm | 3.8 s  | 6.0 s  | -56%          | 0.64x   | Slower | 11.4 → 11.5 s      | 1377 → 2061 MB             |
| claw-health-service            | Lint, warm | 1.1 s  | 1.1 s  | 3%            | 1.03x   | Same   | 3.5 → 3.3 s        | 802 → 659 MB               |
| claw-image-service             | Lint, warm | 1.4 s  | 1.4 s  | -1%           | 0.99x   | Same   | 4.7 → 6.3 s        | 814 → 939 MB               |
| claw-live-service              | Lint, warm | 16.7 s | 2.8 s  | 83%           | 5.99x   | Faster | 94.6 → 16.2 s      | 6419 → 2320 MB             |
| claw-llamacpp-service          | Lint, warm | 1.2 s  | 1.1 s  | 9%            | 1.09x   | Faster | 3.7 → 4.6 s        | 813 → 746 MB               |
| claw-memory-service            | Lint, warm | 1.3 s  | 1.4 s  | -11%          | 0.90x   | Slower | 4.2 → 6.0 s        | 814 → 892 MB               |
| claw-ollama-service            | Lint, warm | 1.2 s  | 1.3 s  | -11%          | 0.90x   | Slower | 3.6 → 5.5 s        | 813 → 959 MB               |
| claw-payment-service           | Lint, warm | 1.5 s  | 1.6 s  | -8%           | 0.93x   | Slower | 4.4 → 7.5 s        | 831 → 1116 MB              |
| claw-plugin-service            | Lint, warm | 6.6 s  | 1.5 s  | 78%           | 4.55x   | Faster | 38.3 → 6.3 s       | 3204 → 998 MB              |
| claw-research-service          | Lint, warm | 1.5 s  | 2.1 s  | -38%          | 0.72x   | Slower | 4.5 → 9.3 s        | 826 → 1321 MB              |
| claw-routing-service           | Lint, warm | 1.5 s  | 1.8 s  | -15%          | 0.87x   | Slower | 4.8 → 8.3 s        | 859 → 1213 MB              |
| claw-security-watchdog         | Lint, warm | 1.3 s  | 2.0 s  | -57%          | 0.64x   | Slower | 3.9 → 5.9 s        | 808 → 796 MB               |
| claw-server-logs-service       | Lint, warm | 1.1 s  | 1.7 s  | -55%          | 0.65x   | Slower | 3.7 → 8.1 s        | 810 → 1325 MB              |
| claw-thread-generation-service | Lint, warm | 1.2 s  | 1.5 s  | -21%          | 0.82x   | Slower | 3.9 → 6.3 s        | 811 → 915 MB               |
| claw-threads-service           | Lint, warm | 1.4 s  | 1.6 s  | -12%          | 0.89x   | Slower | 4.5 → 6.8 s        | 818 → 982 MB               |
| claw-workspace-service         | Lint, warm | 1.5 s  | 1.5 s  | 0%            | 1.00x   | Same   | 4.5 → 7.0 s        | 837 → 1135 MB              |
| **All, one after another**     | Lint, warm | 60.4 s | 51.7 s | 14%           | 1.17x   | Faster | 244 → 204 s        | 6419 → 2320 MB (largest)   |

### Typecheck, cold

| Workspace                      | Operation       | Before | After  | Improvement % | Speedup | Status | CPU before → after | Peak memory before → after |
| ------------------------------ | --------------- | ------ | ------ | ------------- | ------- | ------ | ------------------ | -------------------------- |
| @claw/shared-auth              | Typecheck, cold | 0.7 s  | 0.6 s  | 7%            | 1.08x   | Faster | 1.5 → 1.4 s        | 290 → 275 MB               |
| @claw/shared-constants         | Typecheck, cold | 0.2 s  | 0.2 s  | -2%           | 0.98x   | Same   | 0.4 → 0.4 s        | 99 → 87 MB                 |
| @claw/shared-entitlements      | Typecheck, cold | 0.3 s  | 0.3 s  | -7%           | 0.94x   | Slower | 0.7 → 0.8 s        | 157 → 150 MB               |
| @claw/shared-rabbitmq          | Typecheck, cold | 0.3 s  | 0.3 s  | 7%            | 1.07x   | Faster | 0.6 → 0.7 s        | 136 → 120 MB               |
| @claw/shared-settings          | Typecheck, cold | 0.4 s  | 0.4 s  | 1%            | 1.01x   | Same   | 0.8 → 0.8 s        | 173 → 159 MB               |
| @claw/shared-settings-nest     | Typecheck, cold | 0.4 s  | 0.4 s  | -2%           | 0.98x   | Same   | 1.3 → 1.3 s        | 248 → 236 MB               |
| @claw/shared-types             | Typecheck, cold | 0.3 s  | 0.2 s  | 7%            | 1.08x   | Faster | 0.6 → 0.5 s        | 126 → 112 MB               |
| @claw/shared-utilities         | Typecheck, cold | 0.4 s  | 0.3 s  | 11%           | 1.13x   | Faster | 1.1 → 1.1 s        | 211 → 200 MB               |
| claw-agent-service             | Typecheck, cold | 1.1 s  | 1.1 s  | -2%           | 0.98x   | Same   | 4.4 → 4.3 s        | 675 → 700 MB               |
| claw-audit-service             | Typecheck, cold | 1.8 s  | 1.7 s  | 1%            | 1.01x   | Same   | 6.1 → 6.4 s        | 1173 → 1160 MB             |
| claw-auth-service              | Typecheck, cold | 1.6 s  | 1.6 s  | -1%           | 0.99x   | Same   | 6.6 → 7.0 s        | 1028 → 1023 MB             |
| claw-chat-service              | Typecheck, cold | 1.8 s  | 1.7 s  | 3%            | 1.03x   | Same   | 8.6 → 9.0 s        | 1226 → 1246 MB             |
| claw-client-logs-service       | Typecheck, cold | 1.6 s  | 1.6 s  | -1%           | 0.99x   | Same   | 5.6 → 5.8 s        | 948 → 951 MB               |
| claw-connector-service         | Typecheck, cold | 1.0 s  | 0.9 s  | 5%            | 1.05x   | Faster | 2.9 → 2.7 s        | 520 → 509 MB               |
| claw-file-generation-service   | Typecheck, cold | 0.9 s  | 0.8 s  | 13%           | 1.15x   | Faster | 2.4 → 2.1 s        | 380 → 366 MB               |
| claw-file-service              | Typecheck, cold | 1.2 s  | 1.2 s  | -2%           | 0.98x   | Same   | 4.6 → 4.3 s        | 714 → 699 MB               |
| claw-frontend                  | Typecheck, cold | 3.5 s  | 3.8 s  | -10%          | 0.91x   | Slower | 19.8 → 19.8 s      | 2422 → 2398 MB             |
| claw-health-service            | Typecheck, cold | 0.8 s  | 0.7 s  | 12%           | 1.14x   | Faster | 1.6 → 1.6 s        | 329 → 302 MB               |
| claw-image-service             | Typecheck, cold | 0.9 s  | 0.9 s  | 0%            | 1.00x   | Same   | 2.9 → 3.2 s        | 552 → 541 MB               |
| claw-live-service              | Typecheck, cold | 2.7 s  | 2.8 s  | -4%           | 0.96x   | Same   | 15.0 → 14.3 s      | 1995 → 1876 MB             |
| claw-llamacpp-service          | Typecheck, cold | 0.6 s  | 0.5 s  | 8%            | 1.08x   | Faster | 2.1 → 2.0 s        | 347 → 324 MB               |
| claw-memory-service            | Typecheck, cold | 0.9 s  | 0.9 s  | 0%            | 1.00x   | Same   | 2.7 → 2.8 s        | 492 → 481 MB               |
| claw-ollama-service            | Typecheck, cold | 1.0 s  | 1.0 s  | 5%            | 1.05x   | Faster | 2.9 → 2.8 s        | 495 → 494 MB               |
| claw-payment-service           | Typecheck, cold | 1.2 s  | 1.1 s  | 1%            | 1.01x   | Same   | 4.2 → 4.2 s        | 691 → 670 MB               |
| claw-plugin-service            | Typecheck, cold | 0.7 s  | 0.6 s  | 6%            | 1.06x   | Faster | 3.2 → 3.2 s        | 579 → 565 MB               |
| claw-research-service          | Typecheck, cold | 1.4 s  | 1.4 s  | 2%            | 1.02x   | Same   | 5.2 → 5.4 s        | 871 → 843 MB               |
| claw-routing-service           | Typecheck, cold | 1.4 s  | 1.3 s  | 4%            | 1.05x   | Same   | 5.0 → 4.9 s        | 780 → 772 MB               |
| claw-security-watchdog         | Typecheck, cold | 0.6 s  | 0.6 s  | 8%            | 1.09x   | Faster | 2.7 → 2.6 s        | 417 → 406 MB               |
| claw-server-logs-service       | Typecheck, cold | 1.2 s  | 1.3 s  | -5%           | 0.95x   | Slower | 4.7 → 5.1 s        | 809 → 813 MB               |
| claw-thread-generation-service | Typecheck, cold | 1.4 s  | 1.4 s  | 2%            | 1.02x   | Same   | 4.1 → 3.8 s        | 502 → 509 MB               |
| claw-threads-service           | Typecheck, cold | 0.8 s  | 0.8 s  | -5%           | 0.95x   | Same   | 3.6 → 3.6 s        | 564 → 544 MB               |
| claw-workspace-service         | Typecheck, cold | 1.2 s  | 1.2 s  | 2%            | 1.02x   | Same   | 4.4 → 4.3 s        | 723 → 699 MB               |
| **All, one after another**     | Typecheck, cold | 34.1 s | 33.9 s | 0%            | 1.00x   | Same   | 132 → 132 s        | 2422 → 2398 MB (largest)   |

### Typecheck, warm

| Workspace                      | Operation       | Before | After  | Improvement % | Speedup | Status | CPU before → after | Peak memory before → after |
| ------------------------------ | --------------- | ------ | ------ | ------------- | ------- | ------ | ------------------ | -------------------------- |
| @claw/shared-auth              | Typecheck, warm | 0.3 s  | 0.3 s  | 7%            | 1.08x   | Faster | 0.7 → 0.7 s        | 157 → 144 MB               |
| @claw/shared-constants         | Typecheck, warm | 0.2 s  | 0.2 s  | 17%           | 1.21x   | Faster | 0.4 → 0.4 s        | 93 → 82 MB                 |
| @claw/shared-entitlements      | Typecheck, warm | 0.3 s  | 0.2 s  | 7%            | 1.08x   | Faster | 0.6 → 0.6 s        | 133 → 118 MB               |
| @claw/shared-rabbitmq          | Typecheck, warm | 0.3 s  | 0.2 s  | 8%            | 1.09x   | Faster | 0.6 → 0.6 s        | 123 → 112 MB               |
| @claw/shared-settings          | Typecheck, warm | 0.2 s  | 0.2 s  | 9%            | 1.10x   | Faster | 0.5 → 0.4 s        | 106 → 93 MB                |
| @claw/shared-settings-nest     | Typecheck, warm | 0.3 s  | 0.2 s  | 7%            | 1.08x   | Faster | 0.8 → 0.7 s        | 149 → 139 MB               |
| @claw/shared-types             | Typecheck, warm | 0.2 s  | 0.2 s  | -1%           | 0.99x   | Same   | 0.5 → 0.5 s        | 107 → 94 MB                |
| @claw/shared-utilities         | Typecheck, warm | 0.3 s  | 0.2 s  | 12%           | 1.14x   | Faster | 0.6 → 0.7 s        | 145 → 134 MB               |
| claw-agent-service             | Typecheck, warm | 0.3 s  | 0.4 s  | -4%           | 0.96x   | Same   | 1.2 → 1.2 s        | 244 → 232 MB               |
| claw-audit-service             | Typecheck, warm | 0.3 s  | 0.3 s  | 3%            | 1.03x   | Same   | 1.0 → 1.0 s        | 198 → 186 MB               |
| claw-auth-service              | Typecheck, warm | 0.4 s  | 0.4 s  | -1%           | 0.99x   | Same   | 1.6 → 1.7 s        | 324 → 315 MB               |
| claw-chat-service              | Typecheck, warm | 0.4 s  | 0.4 s  | -6%           | 0.95x   | Slower | 2.1 → 2.2 s        | 391 → 383 MB               |
| claw-client-logs-service       | Typecheck, warm | 0.4 s  | 0.3 s  | 11%           | 1.13x   | Faster | 0.9 → 0.9 s        | 186 → 170 MB               |
| claw-connector-service         | Typecheck, warm | 0.3 s  | 0.3 s  | 8%            | 1.09x   | Faster | 1.0 → 1.0 s        | 204 → 192 MB               |
| claw-file-generation-service   | Typecheck, warm | 0.4 s  | 0.3 s  | 20%           | 1.25x   | Faster | 1.0 → 1.0 s        | 191 → 180 MB               |
| claw-file-service              | Typecheck, warm | 0.4 s  | 0.3 s  | 22%           | 1.28x   | Faster | 1.3 → 1.3 s        | 255 → 236 MB               |
| claw-frontend                  | Typecheck, warm | 1.1 s  | 1.0 s  | 5%            | 1.05x   | Same   | 6.3 → 6.0 s        | 1085 → 1070 MB             |
| claw-health-service            | Typecheck, warm | 0.3 s  | 0.3 s  | 12%           | 1.13x   | Faster | 0.9 → 0.9 s        | 172 → 162 MB               |
| claw-image-service             | Typecheck, warm | 0.3 s  | 0.3 s  | -4%           | 0.96x   | Same   | 1.0 → 1.1 s        | 206 → 198 MB               |
| claw-live-service              | Typecheck, warm | 2.8 s  | 3.1 s  | -9%           | 0.91x   | Slower | 15.0 → 15.9 s      | 1920 → 1882 MB             |
| claw-llamacpp-service          | Typecheck, warm | 0.3 s  | 0.3 s  | 10%           | 1.11x   | Faster | 1.0 → 0.9 s        | 184 → 171 MB               |
| claw-memory-service            | Typecheck, warm | 0.3 s  | 0.3 s  | 1%            | 1.01x   | Same   | 1.1 → 1.2 s        | 202 → 190 MB               |
| claw-ollama-service            | Typecheck, warm | 0.3 s  | 0.3 s  | 7%            | 1.08x   | Faster | 1.1 → 1.0 s        | 206 → 191 MB               |
| claw-payment-service           | Typecheck, warm | 0.4 s  | 0.3 s  | 5%            | 1.05x   | Same   | 1.3 → 1.3 s        | 252 → 234 MB               |
| claw-plugin-service            | Typecheck, warm | 0.7 s  | 0.6 s  | 6%            | 1.07x   | Faster | 3.3 → 3.1 s        | 556 → 554 MB               |
| claw-research-service          | Typecheck, warm | 0.4 s  | 0.4 s  | 3%            | 1.03x   | Same   | 1.7 → 1.6 s        | 304 → 293 MB               |
| claw-routing-service           | Typecheck, warm | 0.4 s  | 0.4 s  | 2%            | 1.02x   | Same   | 1.4 → 1.4 s        | 277 → 263 MB               |
| claw-security-watchdog         | Typecheck, warm | 0.3 s  | 0.3 s  | 7%            | 1.08x   | Faster | 1.0 → 1.0 s        | 191 → 180 MB               |
| claw-server-logs-service       | Typecheck, warm | 0.3 s  | 0.4 s  | -12%          | 0.90x   | Slower | 0.9 → 1.0 s        | 186 → 174 MB               |
| claw-thread-generation-service | Typecheck, warm | 1.0 s  | 1.0 s  | 3%            | 1.03x   | Same   | 2.1 → 1.9 s        | 246 → 248 MB               |
| claw-threads-service           | Typecheck, warm | 0.3 s  | 0.3 s  | 8%            | 1.09x   | Faster | 1.1 → 1.1 s        | 217 → 200 MB               |
| claw-workspace-service         | Typecheck, warm | 0.4 s  | 0.3 s  | 15%           | 1.17x   | Faster | 1.5 → 1.3 s        | 259 → 250 MB               |
| **All, one after another**     | Typecheck, warm | 14.6 s | 14.2 s | 3%            | 1.03x   | Same   | 55.4 → 55.4 s      | 1920 → 1882 MB (largest)   |

### Unit tests, cold

| Workspace                      | Operation        | Before | After  | Improvement % | Speedup | Status          | CPU before → after | Peak memory before → after |
| ------------------------------ | ---------------- | ------ | ------ | ------------- | ------- | --------------- | ------------------ | -------------------------- |
| @claw/shared-auth              | Unit tests, cold | 1.1 s  | 1.1 s  | 0%            | 1.00x   | Unchanged setup | 4.1 → 4.1 s        | 391 → 391 MB               |
| @claw/shared-constants         | Unit tests, cold | 0.6 s  | 0.6 s  | 0%            | 1.00x   | Unchanged setup | 1.3 → 1.3 s        | 251 → 251 MB               |
| @claw/shared-entitlements      | Unit tests, cold | 1.4 s  | 1.4 s  | 0%            | 1.00x   | Unchanged setup | 7.6 → 7.6 s        | 549 → 549 MB               |
| @claw/shared-rabbitmq          | Unit tests, cold | 0.9 s  | 0.8 s  | 18%           | 1.22x   | Faster          | 1.5 → 1.2 s        | 220 → 232 MB               |
| @claw/shared-settings          | Unit tests, cold | 0.7 s  | 0.7 s  | 0%            | 1.00x   | Unchanged setup | 1.7 → 1.7 s        | 265 → 265 MB               |
| @claw/shared-settings-nest     | Unit tests, cold | 2.3 s  | 2.3 s  | 0%            | 1.00x   | Unchanged setup | 11.6 → 11.6 s      | 811 → 811 MB               |
| @claw/shared-types             | Unit tests, cold | 0.9 s  | 0.9 s  | 0%            | 1.00x   | Unchanged setup | 2.9 → 2.9 s        | 412 → 412 MB               |
| @claw/shared-utilities         | Unit tests, cold | 3.0 s  | 2.9 s  | 6%            | 1.07x   | Faster          | 21.1 → 13.5 s      | 675 → 1050 MB              |
| claw-agent-service             | Unit tests, cold | 9.1 s  | 9.5 s  | -4%           | 0.96x   | Same            | 72.7 → 39.7 s      | 1678 → 2418 MB             |
| claw-audit-service             | Unit tests, cold | 3.4 s  | 2.4 s  | 28%           | 1.39x   | Faster          | 37.0 → 20.4 s      | 1033 → 1588 MB             |
| claw-auth-service              | Unit tests, cold | 17.3 s | 7.5 s  | 57%           | 2.31x   | Faster          | 219 → 54.5 s       | 1430 → 3782 MB             |
| claw-chat-service              | Unit tests, cold | 45.4 s | 31.2 s | 31%           | 1.46x   | Faster          | 413 → 89.9 s       | 1888 → 5229 MB             |
| claw-client-logs-service       | Unit tests, cold | 1.6 s  | 1.6 s  | 0%            | 1.00x   | Unchanged setup | 8.6 → 8.6 s        | 688 → 688 MB               |
| claw-connector-service         | Unit tests, cold | 5.2 s  | 2.3 s  | 55%           | 2.23x   | Faster          | 63.9 → 23.1 s      | 1243 → 1969 MB             |
| claw-file-generation-service   | Unit tests, cold | 2.1 s  | 2.1 s  | 0%            | 1.00x   | Unchanged setup | 18.8 → 18.8 s      | 1038 → 1038 MB             |
| claw-file-service              | Unit tests, cold | 18.0 s | 15.5 s | 14%           | 1.16x   | Faster          | 155 → 64.3 s       | 2211 → 4582 MB             |
| claw-frontend                  | Unit tests, cold | 169 s  | 52.4 s | 69%           | 3.23x   | Faster          | 2266 → 407 s       | 3756 → 15538 MB            |
| claw-health-service            | Unit tests, cold | 1.8 s  | 1.8 s  | 0%            | 1.00x   | Unchanged setup | 11.7 → 11.7 s      | 740 → 740 MB               |
| claw-image-service             | Unit tests, cold | 5.4 s  | 4.6 s  | 15%           | 1.17x   | Faster          | 55.9 → 25.4 s      | 1344 → 2017 MB             |
| claw-live-service              | Unit tests, cold | 28.7 s | 16.3 s | 43%           | 1.77x   | Faster          | 330 → 131 s        | 2522 → 5465 MB             |
| claw-llamacpp-service          | Unit tests, cold | 3.7 s  | 2.4 s  | 36%           | 1.56x   | Faster          | 24.1 → 19.4 s      | 1269 → 1489 MB             |
| claw-memory-service            | Unit tests, cold | 4.4 s  | 3.0 s  | 31%           | 1.46x   | Faster          | 39.1 → 23.6 s      | 1428 → 1675 MB             |
| claw-ollama-service            | Unit tests, cold | 2.9 s  | 2.9 s  | 0%            | 1.00x   | Unchanged setup | 21.3 → 21.3 s      | 1525 → 1525 MB             |
| claw-payment-service           | Unit tests, cold | 7.5 s  | 3.8 s  | 49%           | 1.94x   | Faster          | 91.2 → 28.5 s      | 1203 → 2074 MB             |
| claw-plugin-service            | Unit tests, cold | 9.2 s  | 5.4 s  | 41%           | 1.70x   | Faster          | 88.7 → 33.3 s      | 1377 → 2209 MB             |
| claw-research-service          | Unit tests, cold | 16.6 s | 4.9 s  | 71%           | 3.41x   | Faster          | 213 → 52.0 s       | 2011 → 4336 MB             |
| claw-routing-service           | Unit tests, cold | 10.1 s | 3.4 s  | 67%           | 3.01x   | Faster          | 124 → 35.3 s       | 1389 → 2722 MB             |
| claw-security-watchdog         | Unit tests, cold | 7.0 s  | 7.0 s  | 0%            | 1.00x   | Unchanged setup | 66.5 → 66.5 s      | 883 → 883 MB               |
| claw-server-logs-service       | Unit tests, cold | 1.8 s  | 1.8 s  | 0%            | 1.00x   | Unchanged setup | 12.3 → 12.3 s      | 875 → 875 MB               |
| claw-thread-generation-service | Unit tests, cold | 8.0 s  | 4.6 s  | 42%           | 1.72x   | Faster          | 86.0 → 35.3 s      | 1307 → 2433 MB             |
| claw-threads-service           | Unit tests, cold | 10.9 s | 4.4 s  | 60%           | 2.48x   | Faster          | 117 → 37.3 s       | 1343 → 2571 MB             |
| claw-workspace-service         | Unit tests, cold | 10.3 s | 3.2 s  | 69%           | 3.20x   | Faster          | 121 → 31.9 s       | 1192 → 2515 MB             |
| **All, one after another**     | Unit tests, cold | 411 s  | 205 s  | 50%           | 2.01x   | Faster          | 4708 → 1335 s      | 3756 → 15538 MB (largest)  |

### Unit tests, warm

| Workspace                      | Operation        | Before | After  | Improvement % | Speedup | Status          | CPU before → after | Peak memory before → after |
| ------------------------------ | ---------------- | ------ | ------ | ------------- | ------- | --------------- | ------------------ | -------------------------- |
| @claw/shared-auth              | Unit tests, warm | 1.2 s  | 1.2 s  | 0%            | 1.00x   | Unchanged setup | 4.1 → 4.1 s        | 385 → 385 MB               |
| @claw/shared-constants         | Unit tests, warm | 0.6 s  | 0.6 s  | 0%            | 1.00x   | Unchanged setup | 1.3 → 1.3 s        | 252 → 252 MB               |
| @claw/shared-entitlements      | Unit tests, warm | 1.5 s  | 1.5 s  | 0%            | 1.00x   | Unchanged setup | 7.9 → 7.9 s        | 553 → 553 MB               |
| @claw/shared-rabbitmq          | Unit tests, warm | 0.9 s  | 0.8 s  | 19%           | 1.24x   | Faster          | 1.5 → 1.2 s        | 221 → 234 MB               |
| @claw/shared-settings          | Unit tests, warm | 0.6 s  | 0.6 s  | 0%            | 1.00x   | Unchanged setup | 1.6 → 1.6 s        | 277 → 277 MB               |
| @claw/shared-settings-nest     | Unit tests, warm | 2.3 s  | 2.3 s  | 0%            | 1.00x   | Unchanged setup | 11.3 → 11.3 s      | 759 → 759 MB               |
| @claw/shared-types             | Unit tests, warm | 0.9 s  | 0.9 s  | 0%            | 1.00x   | Unchanged setup | 2.9 → 2.9 s        | 418 → 418 MB               |
| @claw/shared-utilities         | Unit tests, warm | 2.7 s  | 2.8 s  | -3%           | 0.97x   | Same            | 20.1 → 13.8 s      | 689 → 1054 MB              |
| claw-agent-service             | Unit tests, warm | 11.5 s | 8.4 s  | 27%           | 1.36x   | Faster          | 75.8 → 37.0 s      | 1743 → 2304 MB             |
| claw-audit-service             | Unit tests, warm | 3.7 s  | 2.4 s  | 33%           | 1.49x   | Faster          | 37.8 → 21.3 s      | 1024 → 1605 MB             |
| claw-auth-service              | Unit tests, warm | 16.6 s | 6.2 s  | 62%           | 2.66x   | Faster          | 214 → 53.1 s       | 1705 → 3591 MB             |
| claw-chat-service              | Unit tests, warm | 41.8 s | 24.9 s | 41%           | 1.68x   | Faster          | 433 → 82.1 s       | 2327 → 4814 MB             |
| claw-client-logs-service       | Unit tests, warm | 1.3 s  | 1.3 s  | 0%            | 1.00x   | Unchanged setup | 7.5 → 7.5 s        | 694 → 694 MB               |
| claw-connector-service         | Unit tests, warm | 6.0 s  | 2.9 s  | 52%           | 2.09x   | Faster          | 65.3 → 24.3 s      | 1284 → 1942 MB             |
| claw-file-generation-service   | Unit tests, warm | 2.2 s  | 2.2 s  | 0%            | 1.00x   | Unchanged setup | 19.4 → 19.4 s      | 1050 → 1050 MB             |
| claw-file-service              | Unit tests, warm | 17.1 s | 16.0 s | 7%            | 1.07x   | Faster          | 153 → 64.8 s       | 2886 → 4402 MB             |
| claw-frontend                  | Unit tests, warm | 169 s  | 47.1 s | 72%           | 3.60x   | Faster          | 2272 → 409 s       | 3970 → 15014 MB            |
| claw-health-service            | Unit tests, warm | 1.8 s  | 1.8 s  | 0%            | 1.00x   | Unchanged setup | 11.6 → 11.6 s      | 728 → 728 MB               |
| claw-image-service             | Unit tests, warm | 6.2 s  | 4.9 s  | 22%           | 1.27x   | Faster          | 56.1 → 24.8 s      | 1488 → 1839 MB             |
| claw-live-service              | Unit tests, warm | 30.0 s | 12.2 s | 59%           | 2.47x   | Faster          | 334 → 118 s        | 2702 → 5179 MB             |
| claw-llamacpp-service          | Unit tests, warm | 2.7 s  | 2.5 s  | 7%            | 1.07x   | Faster          | 23.4 → 19.5 s      | 1233 → 1483 MB             |
| claw-memory-service            | Unit tests, warm | 5.6 s  | 2.8 s  | 50%           | 1.98x   | Faster          | 42.3 → 24.1 s      | 1370 → 1681 MB             |
| claw-ollama-service            | Unit tests, warm | 3.0 s  | 3.0 s  | 0%            | 1.00x   | Unchanged setup | 22.0 → 22.0 s      | 1572 → 1572 MB             |
| claw-payment-service           | Unit tests, warm | 7.9 s  | 4.2 s  | 47%           | 1.90x   | Faster          | 90.8 → 30.1 s      | 1220 → 2070 MB             |
| claw-plugin-service            | Unit tests, warm | 9.6 s  | 5.5 s  | 43%           | 1.74x   | Faster          | 86.8 → 33.6 s      | 1315 → 2187 MB             |
| claw-research-service          | Unit tests, warm | 16.8 s | 5.5 s  | 67%           | 3.05x   | Faster          | 209 → 53.9 s       | 1910 → 4184 MB             |
| claw-routing-service           | Unit tests, warm | 10.9 s | 3.4 s  | 69%           | 3.23x   | Faster          | 130 → 35.3 s       | 1468 → 2577 MB             |
| claw-security-watchdog         | Unit tests, warm | 7.2 s  | 7.2 s  | 0%            | 1.00x   | Unchanged setup | 71.4 → 71.4 s      | 1010 → 1010 MB             |
| claw-server-logs-service       | Unit tests, warm | 2.1 s  | 2.1 s  | 0%            | 1.00x   | Unchanged setup | 12.1 → 12.1 s      | 920 → 920 MB               |
| claw-thread-generation-service | Unit tests, warm | 7.6 s  | 4.9 s  | 35%           | 1.55x   | Faster          | 83.3 → 38.1 s      | 1374 → 2285 MB             |
| claw-threads-service           | Unit tests, warm | 9.9 s  | 4.9 s  | 50%           | 2.00x   | Faster          | 114 → 39.4 s       | 1347 → 2417 MB             |
| claw-workspace-service         | Unit tests, warm | 9.9 s  | 3.8 s  | 61%           | 2.59x   | Faster          | 123 → 33.5 s       | 1363 → 2595 MB             |
| **All, one after another**     | Unit tests, warm | 411 s  | 191 s  | 54%           | 2.16x   | Faster          | 4739 → 1331 s      | 3970 → 15014 MB (largest)  |

### Coverage

| Workspace                      | Operation | Before | After  | Improvement % | Speedup | Status          | CPU before → after | Peak memory before → after |
| ------------------------------ | --------- | ------ | ------ | ------------- | ------- | --------------- | ------------------ | -------------------------- |
| @claw/shared-auth              | Coverage  | 1.3 s  | 1.3 s  | 0%            | 1.00x   | Unchanged setup | 4.8 → 4.8 s        | 415 → 415 MB               |
| @claw/shared-constants         | Coverage  | 0.7 s  | 0.7 s  | 0%            | 1.00x   | Unchanged setup | 1.6 → 1.6 s        | 269 → 269 MB               |
| @claw/shared-entitlements      | Coverage  | 2.1 s  | 2.1 s  | 0%            | 1.00x   | Unchanged setup | 9.7 → 9.7 s        | 605 → 605 MB               |
| @claw/shared-rabbitmq          | Coverage  | 1.0 s  | 0.9 s  | 10%           | 1.11x   | Faster          | 1.7 → 1.5 s        | 234 → 241 MB               |
| @claw/shared-settings          | Coverage  | 0.9 s  | 0.9 s  | 0%            | 1.00x   | Unchanged setup | 2.2 → 2.2 s        | 297 → 297 MB               |
| @claw/shared-settings-nest     | Coverage  | 2.9 s  | 2.9 s  | 0%            | 1.00x   | Unchanged setup | 14.4 → 14.4 s      | 873 → 873 MB               |
| @claw/shared-types             | Coverage  | 1.1 s  | 1.1 s  | 0%            | 1.00x   | Unchanged setup | 3.6 → 3.6 s        | 459 → 459 MB               |
| @claw/shared-utilities         | Coverage  | 3.3 s  | 3.3 s  | 2%            | 1.02x   | Same            | 24.8 → 16.1 s      | 735 → 1183 MB              |
| claw-agent-service             | Coverage  | 12.0 s | 10.5 s | 13%           | 1.14x   | Faster          | 91.7 → 48.2 s      | 1720 → 2680 MB             |
| claw-audit-service             | Coverage  | 4.9 s  | 3.0 s  | 39%           | 1.65x   | Faster          | 47.1 → 25.7 s      | 1146 → 1801 MB             |
| claw-auth-service              | Coverage  | 22.6 s | 9.2 s  | 59%           | 2.46x   | Faster          | 264 → 71.4 s       | 1601 → 4161 MB             |
| claw-chat-service              | Coverage  | 62.1 s | 39.1 s | 37%           | 1.59x   | Faster          | 531 → 132 s        | 2041 → 5829 MB             |
| claw-client-logs-service       | Coverage  | 1.5 s  | 1.5 s  | 0%            | 1.00x   | Unchanged setup | 8.8 → 8.8 s        | 807 → 807 MB               |
| claw-connector-service         | Coverage  | 7.8 s  | 4.0 s  | 48%           | 1.93x   | Faster          | 82.8 → 31.5 s      | 1341 → 2230 MB             |
| claw-file-generation-service   | Coverage  | 2.9 s  | 2.9 s  | 0%            | 1.00x   | Unchanged setup | 23.6 → 23.6 s      | 1159 → 1159 MB             |
| claw-file-service              | Coverage  | 19.1 s | 16.7 s | 12%           | 1.14x   | Faster          | 182 → 85.8 s       | 2495 → 5060 MB             |
| claw-frontend                  | Coverage  | 205 s  | 69.8 s | 66%           | 2.94x   | Faster          | 2682 → 663 s       | 3881 → 16916 MB            |
| claw-health-service            | Coverage  | 2.2 s  | 2.2 s  | 0%            | 1.00x   | Unchanged setup | 14.0 → 14.0 s      | 795 → 795 MB               |
| claw-image-service             | Coverage  | 7.6 s  | 5.2 s  | 32%           | 1.46x   | Faster          | 69.4 → 32.9 s      | 1488 → 2267 MB             |
| claw-live-service              | Coverage  | 42.2 s | 21.2 s | 50%           | 1.99x   | Faster          | 421 → 169 s        | 2568 → 6113 MB             |
| claw-llamacpp-service          | Coverage  | 3.4 s  | 3.3 s  | 2%            | 1.02x   | Same            | 28.4 → 23.8 s      | 1287 → 1643 MB             |
| claw-memory-service            | Coverage  | 6.7 s  | 3.6 s  | 46%           | 1.85x   | Faster          | 50.1 → 28.7 s      | 1550 → 1928 MB             |
| claw-ollama-service            | Coverage  | 4.0 s  | 4.0 s  | 0%            | 1.00x   | Unchanged setup | 27.4 → 27.4 s      | 1635 → 1635 MB             |
| claw-payment-service           | Coverage  | 9.7 s  | 6.1 s  | 37%           | 1.58x   | Faster          | 111 → 38.9 s       | 1318 → 2375 MB             |
| claw-plugin-service            | Coverage  | 11.6 s | 6.7 s  | 42%           | 1.73x   | Faster          | 107 → 42.0 s       | 1491 → 2493 MB             |
| claw-research-service          | Coverage  | 21.4 s | 8.2 s  | 62%           | 2.61x   | Faster          | 258 → 73.9 s       | 2360 → 4759 MB             |
| claw-routing-service           | Coverage  | 14.2 s | 6.1 s  | 57%           | 2.33x   | Faster          | 157 → 50.3 s       | 1506 → 3180 MB             |
| claw-security-watchdog         | Coverage  | 7.9 s  | 7.9 s  | 0%            | 1.00x   | Unchanged setup | 81.8 → 81.8 s      | 958 → 958 MB               |
| claw-server-logs-service       | Coverage  | 2.2 s  | 2.2 s  | 0%            | 1.00x   | Unchanged setup | 14.2 → 14.2 s      | 954 → 954 MB               |
| claw-thread-generation-service | Coverage  | 10.1 s | 5.6 s  | 45%           | 1.82x   | Faster          | 106 → 45.0 s       | 1498 → 2831 MB             |
| claw-threads-service           | Coverage  | 13.0 s | 5.7 s  | 56%           | 2.27x   | Faster          | 142 → 46.3 s       | 1507 → 3060 MB             |
| claw-workspace-service         | Coverage  | 13.0 s | 5.2 s  | 60%           | 2.50x   | Faster          | 149 → 41.3 s       | 1366 → 2923 MB             |
| **All, one after another**     | Coverage  | 521 s  | 263 s  | 49%           | 1.98x   | Faster          | 5712 → 1873 s      | 3881 → 16916 MB (largest)  |

### Build

| Workspace                      | Operation | Before | After  | Improvement % | Speedup | Status | CPU before → after | Peak memory before → after |
| ------------------------------ | --------- | ------ | ------ | ------------- | ------- | ------ | ------------------ | -------------------------- |
| @claw/shared-auth              | Build     | 0.7 s  | 0.6 s  | 13%           | 1.14x   | Faster | 1.4 → 1.3 s        | 264 → 266 MB               |
| @claw/shared-constants         | Build     | 0.3 s  | 0.2 s  | 29%           | 1.42x   | Faster | 0.5 → 0.4 s        | 94 → 95 MB                 |
| @claw/shared-entitlements      | Build     | 0.3 s  | 0.3 s  | 22%           | 1.28x   | Faster | 0.7 → 0.6 s        | 126 → 127 MB               |
| @claw/shared-rabbitmq          | Build     | 0.3 s  | 0.2 s  | 34%           | 1.53x   | Faster | 0.7 → 0.5 s        | 118 → 117 MB               |
| @claw/shared-settings          | Build     | 0.4 s  | 0.3 s  | 24%           | 1.32x   | Faster | 0.8 → 0.6 s        | 150 → 153 MB               |
| @claw/shared-settings-nest     | Build     | 0.4 s  | 0.3 s  | 28%           | 1.40x   | Faster | 0.9 → 0.8 s        | 172 → 172 MB               |
| @claw/shared-types             | Build     | 0.5 s  | 0.3 s  | 47%           | 1.89x   | Faster | 0.8 → 0.7 s        | 128 → 131 MB               |
| @claw/shared-utilities         | Build     | 0.5 s  | 0.3 s  | 45%           | 1.82x   | Faster | 1.0 → 0.9 s        | 162 → 164 MB               |
| claw-agent-service             | Build     | 1.3 s  | 1.2 s  | 12%           | 1.13x   | Faster | 3.8 → 3.8 s        | 603 → 608 MB               |
| claw-audit-service             | Build     | 1.9 s  | 1.7 s  | 6%            | 1.07x   | Faster | 6.9 → 6.1 s        | 1105 → 1062 MB             |
| claw-auth-service              | Build     | 1.8 s  | 1.4 s  | 20%           | 1.25x   | Faster | 5.9 → 5.7 s        | 787 → 787 MB               |
| claw-chat-service              | Build     | 2.0 s  | 1.4 s  | 30%           | 1.43x   | Faster | 7.2 → 6.1 s        | 850 → 808 MB               |
| claw-client-logs-service       | Build     | 1.7 s  | 1.4 s  | 13%           | 1.15x   | Faster | 5.7 → 5.1 s        | 919 → 925 MB               |
| claw-connector-service         | Build     | 1.1 s  | 0.9 s  | 19%           | 1.24x   | Faster | 2.5 → 2.5 s        | 454 → 450 MB               |
| claw-file-generation-service   | Build     | 1.0 s  | 0.8 s  | 17%           | 1.21x   | Faster | 2.1 → 1.9 s        | 340 → 342 MB               |
| claw-file-service              | Build     | 1.2 s  | 1.0 s  | 18%           | 1.22x   | Faster | 3.4 → 3.2 s        | 538 → 536 MB               |
| claw-frontend                  | Build     | 86.8 s | 85.0 s | 2%            | 1.02x   | Same   | 175 → 173 s        | 6707 → 6664 MB             |
| claw-health-service            | Build     | 0.8 s  | 0.7 s  | 10%           | 1.12x   | Faster | 1.7 → 1.6 s        | 291 → 291 MB               |
| claw-image-service             | Build     | 1.2 s  | 1.0 s  | 14%           | 1.17x   | Faster | 2.8 → 2.8 s        | 485 → 482 MB               |
| claw-live-service              | Build     | 3.5 s  | 3.0 s  | 13%           | 1.15x   | Faster | 10.4 → 9.6 s       | 1040 → 1044 MB             |
| claw-llamacpp-service          | Build     | 0.8 s  | 0.5 s  | 36%           | 1.56x   | Faster | 2.0 → 1.7 s        | 311 → 309 MB               |
| claw-memory-service            | Build     | 1.1 s  | 0.8 s  | 20%           | 1.25x   | Faster | 2.6 → 2.4 s        | 453 → 454 MB               |
| claw-ollama-service            | Build     | 1.0 s  | 0.8 s  | 23%           | 1.30x   | Faster | 2.6 → 2.5 s        | 457 → 452 MB               |
| claw-payment-service           | Build     | 1.3 s  | 1.0 s  | 18%           | 1.22x   | Faster | 3.4 → 3.3 s        | 568 → 563 MB               |
| claw-plugin-service            | Build     | 1.8 s  | 1.3 s  | 26%           | 1.36x   | Faster | 4.5 → 3.9 s        | 446 → 460 MB               |
| claw-research-service          | Build     | 1.5 s  | 1.2 s  | 19%           | 1.24x   | Faster | 4.5 → 4.5 s        | 706 → 692 MB               |
| claw-routing-service           | Build     | 1.6 s  | 1.3 s  | 21%           | 1.27x   | Faster | 5.1 → 4.5 s        | 661 → 662 MB               |
| claw-security-watchdog         | Build     | 0.7 s  | 0.4 s  | 42%           | 1.71x   | Faster | 1.8 → 1.7 s        | 269 → 278 MB               |
| claw-server-logs-service       | Build     | 1.3 s  | 1.1 s  | 15%           | 1.17x   | Faster | 4.6 → 4.2 s        | 761 → 771 MB               |
| claw-thread-generation-service | Build     | 1.4 s  | 1.3 s  | 9%            | 1.10x   | Faster | 3.3 → 3.4 s        | 397 → 402 MB               |
| claw-threads-service           | Build     | 1.6 s  | 1.3 s  | 17%           | 1.20x   | Faster | 3.9 → 3.5 s        | 437 → 446 MB               |
| claw-workspace-service         | Build     | 1.4 s  | 1.1 s  | 24%           | 1.31x   | Faster | 3.9 → 3.6 s        | 612 → 621 MB               |
| **All, one after another**     | Build     | 123 s  | 114 s  | 7%            | 1.08x   | Faster | 276 → 266 s        | 6707 → 6664 MB (largest)   |

### Frontend build with the kept cache

The build table above is a cold build. With the cache kept, earlier rounds on 5 CPUs measured 129 s cold, 94 s with
nothing changed and 88 s after a small edit. On `main` every build is cold.

## 5. Local totals by workspace

### Total, cold (lint, typecheck, tests, coverage, build)

| Workspace                      | Operation   | Before | After  | Improvement % | Speedup | Status | CPU before → after |
| ------------------------------ | ----------- | ------ | ------ | ------------- | ------- | ------ | ------------------ |
| @claw/shared-auth              | Total, cold | 6.8 s  | 4.8 s  | 30%           | 1.43x   | Faster | 26.3 → 14.8 s      |
| @claw/shared-constants         | Total, cold | 3.7 s  | 2.5 s  | 32%           | 1.46x   | Faster | 12.9 → 5.5 s       |
| @claw/shared-entitlements      | Total, cold | 6.4 s  | 4.9 s  | 23%           | 1.30x   | Faster | 30.5 → 20.9 s      |
| @claw/shared-rabbitmq          | Total, cold | 3.9 s  | 2.9 s  | 26%           | 1.35x   | Faster | 6.9 → 5.7 s        |
| @claw/shared-settings          | Total, cold | 4.5 s  | 3.1 s  | 32%           | 1.46x   | Faster | 9.4 → 7.5 s        |
| @claw/shared-settings-nest     | Total, cold | 8.5 s  | 6.8 s  | 19%           | 1.24x   | Faster | 32.5 → 31.2 s      |
| @claw/shared-types             | Total, cold | 4.8 s  | 3.4 s  | 29%           | 1.41x   | Faster | 11.4 → 9.8 s       |
| @claw/shared-utilities         | Total, cold | 11.1 s | 8.0 s  | 28%           | 1.40x   | Faster | 54.8 → 35.0 s      |
| claw-agent-service             | Total, cold | 29.8 s | 23.7 s | 21%           | 1.26x   | Faster | 209 → 102 s        |
| claw-audit-service             | Total, cold | 17.3 s | 11.1 s | 36%           | 1.56x   | Faster | 129 → 68.8 s       |
| claw-auth-service              | Total, cold | 54.1 s | 21.7 s | 60%           | 2.50x   | Faster | 562 → 149 s        |
| claw-chat-service              | Total, cold | 127 s  | 76.6 s | 40%           | 1.65x   | Faster | 1049 → 252 s       |
| claw-client-logs-service       | Total, cold | 10.7 s | 7.9 s  | 26%           | 1.35x   | Faster | 51.6 → 36.0 s      |
| claw-connector-service         | Total, cold | 20.1 s | 9.6 s  | 52%           | 2.10x   | Faster | 181 → 65.3 s       |
| claw-file-generation-service   | Total, cold | 11.2 s | 8.0 s  | 29%           | 1.40x   | Faster | 70.5 → 51.1 s      |
| claw-file-service              | Total, cold | 46.5 s | 36.1 s | 22%           | 1.29x   | Faster | 386 → 165 s        |
| claw-frontend                  | Total, cold | 487 s  | 217 s  | 55%           | 2.25x   | Faster | 5258 → 1274 s      |
| claw-health-service            | Total, cold | 8.8 s  | 6.5 s  | 27%           | 1.36x   | Faster | 46.0 → 32.5 s      |
| claw-image-service             | Total, cold | 20.1 s | 13.2 s | 35%           | 1.53x   | Faster | 160 → 70.5 s       |
| claw-live-service              | Total, cold | 93.5 s | 46.1 s | 51%           | 2.03x   | Faster | 868 → 339 s        |
| claw-llamacpp-service          | Total, cold | 12.9 s | 7.8 s  | 39%           | 1.65x   | Faster | 80.5 → 51.1 s      |
| claw-memory-service            | Total, cold | 18.1 s | 9.7 s  | 46%           | 1.86x   | Faster | 122 → 63.0 s       |
| claw-ollama-service            | Total, cold | 14.2 s | 10.0 s | 29%           | 1.41x   | Faster | 83.9 → 60.1 s      |
| claw-payment-service           | Total, cold | 26.3 s | 13.7 s | 48%           | 1.91x   | Faster | 248 → 82.2 s       |
| claw-plugin-service            | Total, cold | 30.0 s | 15.7 s | 48%           | 1.91x   | Faster | 243 → 89.2 s       |
| claw-research-service          | Total, cold | 50.3 s | 17.9 s | 64%           | 2.80x   | Faster | 536 → 145 s        |
| claw-routing-service           | Total, cold | 35.2 s | 13.8 s | 61%           | 2.55x   | Faster | 338 → 104 s        |
| claw-security-watchdog         | Total, cold | 22.6 s | 17.7 s | 22%           | 1.27x   | Faster | 189 → 158 s        |
| claw-server-logs-service       | Total, cold | 11.2 s | 8.0 s  | 28%           | 1.40x   | Faster | 60.2 → 43.0 s      |
| claw-thread-generation-service | Total, cold | 26.9 s | 14.3 s | 47%           | 1.88x   | Faster | 233 → 93.4 s       |
| claw-threads-service           | Total, cold | 32.5 s | 13.7 s | 58%           | 2.37x   | Faster | 303 → 97.0 s       |
| claw-workspace-service         | Total, cold | 33.3 s | 12.2 s | 63%           | 2.73x   | Faster | 321 → 88.3 s       |
| **All, one after another**     | Total, cold | 1289 s | 668 s  | 48%           | 1.93x   | Faster | 11911 → 3811 s     |

### Total, warm (lint, typecheck, tests)

| Workspace                      | Operation   | Before | After  | Improvement % | Speedup | Status | CPU before → after |
| ------------------------------ | ----------- | ------ | ------ | ------------- | ------- | ------ | ------------------ |
| @claw/shared-auth              | Total, warm | 2.4 s  | 2.6 s  | -5%           | 0.95x   | Slower | 7.9 → 8.0 s        |
| @claw/shared-constants         | Total, warm | 1.9 s  | 1.5 s  | 17%           | 1.21x   | Faster | 5.1 → 3.4 s        |
| @claw/shared-entitlements      | Total, warm | 2.7 s  | 2.5 s  | 7%            | 1.07x   | Faster | 11.7 → 10.7 s      |
| @claw/shared-rabbitmq          | Total, warm | 1.7 s  | 1.7 s  | -2%           | 0.98x   | Same   | 2.8 → 3.5 s        |
| @claw/shared-settings          | Total, warm | 1.4 s  | 1.7 s  | -19%          | 0.84x   | Slower | 2.8 → 4.3 s        |
| @claw/shared-settings-nest     | Total, warm | 3.1 s  | 3.4 s  | -9%           | 0.92x   | Slower | 12.9 → 15.1 s      |
| @claw/shared-types             | Total, warm | 1.7 s  | 2.1 s  | -22%          | 0.82x   | Slower | 4.1 → 5.4 s        |
| @claw/shared-utilities         | Total, warm | 3.6 s  | 4.2 s  | -17%          | 0.86x   | Slower | 21.5 → 17.8 s      |
| claw-agent-service             | Total, warm | 13.1 s | 10.2 s | 22%           | 1.28x   | Faster | 80.8 → 45.1 s      |
| claw-audit-service             | Total, warm | 5.1 s  | 4.9 s  | 3%            | 1.03x   | Same   | 42.4 → 32.9 s      |
| claw-auth-service              | Total, warm | 18.7 s | 8.5 s  | 55%           | 2.20x   | Faster | 221 → 63.9 s       |
| claw-chat-service              | Total, warm | 43.7 s | 28.2 s | 35%           | 1.55x   | Faster | 440 → 98.1 s       |
| claw-client-logs-service       | Total, warm | 2.7 s  | 3.4 s  | -25%          | 0.80x   | Slower | 11.7 → 16.2 s      |
| claw-connector-service         | Total, warm | 7.5 s  | 4.6 s  | 39%           | 1.64x   | Faster | 70.0 → 30.9 s      |
| claw-file-generation-service   | Total, warm | 3.8 s  | 3.6 s  | 4%            | 1.04x   | Same   | 24.3 → 24.5 s      |
| claw-file-service              | Total, warm | 18.8 s | 17.9 s | 5%            | 1.05x   | Same   | 158 → 73.4 s       |
| claw-frontend                  | Total, warm | 174 s  | 54.1 s | 69%           | 3.22x   | Faster | 2290 → 427 s       |
| claw-health-service            | Total, warm | 3.2 s  | 3.2 s  | 2%            | 1.02x   | Same   | 16.0 → 15.8 s      |
| claw-image-service             | Total, warm | 7.9 s  | 6.6 s  | 17%           | 1.20x   | Faster | 61.8 → 32.2 s      |
| claw-live-service              | Total, warm | 49.5 s | 18.1 s | 64%           | 2.74x   | Faster | 443 → 150 s        |
| claw-llamacpp-service          | Total, warm | 4.1 s  | 3.8 s  | 7%            | 1.08x   | Faster | 28.0 → 25.0 s      |
| claw-memory-service            | Total, warm | 7.2 s  | 4.6 s  | 37%           | 1.58x   | Faster | 47.6 → 31.2 s      |
| claw-ollama-service            | Total, warm | 4.5 s  | 4.6 s  | -2%           | 0.98x   | Same   | 26.6 → 28.5 s      |
| claw-payment-service           | Total, warm | 9.7 s  | 6.1 s  | 37%           | 1.60x   | Faster | 96.4 → 38.9 s      |
| claw-plugin-service            | Total, warm | 16.9 s | 7.6 s  | 55%           | 2.22x   | Faster | 128 → 43.0 s       |
| claw-research-service          | Total, warm | 18.7 s | 8.0 s  | 57%           | 2.35x   | Faster | 215 → 64.8 s       |
| claw-routing-service           | Total, warm | 12.9 s | 5.5 s  | 57%           | 2.33x   | Faster | 136 → 44.9 s       |
| claw-security-watchdog         | Total, warm | 8.8 s  | 9.5 s  | -8%           | 0.93x   | Slower | 76.3 → 78.3 s      |
| claw-server-logs-service       | Total, warm | 3.5 s  | 4.2 s  | -18%          | 0.84x   | Slower | 16.8 → 21.3 s      |
| claw-thread-generation-service | Total, warm | 9.9 s  | 7.4 s  | 25%           | 1.33x   | Faster | 89.2 → 46.3 s      |
| claw-threads-service           | Total, warm | 11.6 s | 6.8 s  | 41%           | 1.70x   | Faster | 120 → 47.3 s       |
| claw-workspace-service         | Total, warm | 11.8 s | 5.6 s  | 52%           | 2.09x   | Faster | 129 → 41.7 s       |
| **All, one after another**     | Total, warm | 486 s  | 257 s  | 47%           | 1.90x   | Faster | 5038 → 1590 s      |

## 6. Whole-repository commands and hooks

These run workspaces in parallel, so they show the wait a person sees. Sections 4 and 5 add workspaces up one by one.
Each row is a median of three rounds, except the last, which is one run.

| Workspace | Operation                                                                   | Before       | After  | Improvement % | Speedup | Status                                    |
| --------- | --------------------------------------------------------------------------- | ------------ | ------ | ------------- | ------- | ----------------------------------------- |
| All       | Lint gate, cold                                                             | 244.3 s      | 25.6 s | 90%           | 9.54x   | Faster                                    |
| All       | Lint gate, warm                                                             | 18.5 s       | 25.9 s | -40%          | 0.71x   | Slower                                    |
| All       | `npm run lint`                                                              | 61.0 s       | 29.9 s | 51%           | 2.04x   | Faster                                    |
| All       | `npm run typecheck`                                                         | 12.0 s       | 7.5 s  | 38%           | 1.60x   | Faster                                    |
| Hook      | Commit, documents only                                                      | 11.9 s       | 5.5 s  | 54%           | 2.16x   | Faster                                    |
| Hook      | Commit, one service file                                                    | 16.4 s       | 7.1 s  | 57%           | 2.31x   | Faster                                    |
| Hook      | Commit, shared package                                                      | 23.1 s       | 16.4 s | 29%           | 1.41x   | Faster                                    |
| Hook      | Push, one service file                                                      | 10.4 s       | 8.8 s  | 15%           | 1.18x   | Faster, but uses more CPU (11.1 → 13.6 s) |
| All       | Every pre-push gate at once (lint, typecheck, tests, builds, tooling tests) | not measured | 354 s  | —             | —       | Passed                                    |

## 7. GitHub Actions results by workspace

Time of the check itself, without job start-up. Two things to know before reading the lint and typecheck rows:

- The old lint and typecheck steps restored a cache, so unchanged code took about a second. The new ones check
  everything each time.
- The new lint, typecheck and build jobs run several workspaces at once on one machine, so each one looks slower. The job
  as a whole is much cheaper: section 1 shows lint and typecheck falling from 986 to 201 s of machine time.

GitHub does not report CPU or memory per step, so those are measured locally only.

| Workspace                      | Operation                                 | Before | After | Improvement % | Speedup | Status                   |
| ------------------------------ | ----------------------------------------- | ------ | ----- | ------------- | ------- | ------------------------ |
| @claw/shared-auth              | Lint                                      | 1.0 s  | 5.5 s | -450%         | 0.18x   | Slower alone, shared job |
| @claw/shared-auth              | Typecheck                                 | 0.5 s  | 3.1 s | -520%         | 0.16x   | Slower alone, shared job |
| @claw/shared-auth              | Build                                     | 1.5 s  | 1.0 s | 33%           | 1.50x   | Faster                   |
| @claw/shared-auth              | Tests with coverage                       | 3.5 s  | 3.0 s | 14%           | 1.17x   | Faster                   |
| @claw/shared-constants         | Lint                                      | 1.0 s  | 3.3 s | -230%         | 0.30x   | Slower alone, shared job |
| @claw/shared-constants         | Typecheck                                 | 1.0 s  | 0.6 s | 40%           | 1.67x   | Faster                   |
| @claw/shared-constants         | Build                                     | 1.0 s  | 0.5 s | 50%           | 2.00x   | Faster                   |
| @claw/shared-constants         | Tests with coverage                       | 1.0 s  | 1.0 s | 0%            | 1.00x   | Same                     |
| @claw/shared-entitlements      | Lint                                      | 1.0 s  | 3.6 s | -260%         | 0.28x   | Slower alone, shared job |
| @claw/shared-entitlements      | Typecheck                                 | 1.0 s  | 1.0 s | 0%            | 1.00x   | Same                     |
| @claw/shared-entitlements      | Build                                     | 1.0 s  | 0.3 s | 70%           | 3.33x   | Faster                   |
| @claw/shared-entitlements      | Tests with coverage                       | 3.5 s  | 4.0 s | -14%          | 0.88x   | Slower                   |
| @claw/shared-rabbitmq          | Lint                                      | 1.0 s  | 2.5 s | -150%         | 0.40x   | Slower alone, shared job |
| @claw/shared-rabbitmq          | Typecheck                                 | 0.5 s  | 0.8 s | -60%          | 0.63x   | Slower alone, shared job |
| @claw/shared-rabbitmq          | Build                                     | 1.0 s  | 0.2 s | 80%           | 5.00x   | Faster                   |
| @claw/shared-rabbitmq          | Tests with coverage                       | 2.0 s  | 2.0 s | 0%            | 1.00x   | Same                     |
| @claw/shared-settings          | Lint                                      | 1.0 s  | 3.0 s | -200%         | 0.33x   | Slower alone, shared job |
| @claw/shared-settings          | Typecheck                                 | 0.5 s  | 1.5 s | -200%         | 0.33x   | Slower alone, shared job |
| @claw/shared-settings          | Build                                     | 1.0 s  | 0.6 s | 40%           | 1.67x   | Faster                   |
| @claw/shared-settings          | Tests with coverage                       | 1.5 s  | 2.0 s | -33%          | 0.75x   | Slower                   |
| @claw/shared-settings-nest     | Lint                                      | 1.0 s  | 3.1 s | -210%         | 0.32x   | Slower alone, shared job |
| @claw/shared-settings-nest     | Typecheck                                 | 1.0 s  | 1.7 s | -70%          | 0.59x   | Slower alone, shared job |
| @claw/shared-settings-nest     | Build                                     | 1.0 s  | 0.5 s | 50%           | 2.00x   | Faster                   |
| @claw/shared-settings-nest     | Tests with coverage                       | 6.0 s  | 6.0 s | 0%            | 1.00x   | Same                     |
| @claw/shared-types             | Lint                                      | 1.0 s  | 2.8 s | -180%         | 0.36x   | Slower alone, shared job |
| @claw/shared-types             | Typecheck                                 | 0.5 s  | 0.8 s | -60%          | 0.63x   | Slower alone, shared job |
| @claw/shared-types             | Build                                     | 1.0 s  | 0.4 s | 60%           | 2.50x   | Faster                   |
| @claw/shared-types             | Tests with coverage                       | 2.0 s  | 2.0 s | 0%            | 1.00x   | Same                     |
| @claw/shared-utilities         | Lint                                      | 1.0 s  | 2.9 s | -190%         | 0.34x   | Slower alone, shared job |
| @claw/shared-utilities         | Typecheck                                 | 0.5 s  | 1.4 s | -180%         | 0.36x   | Slower alone, shared job |
| @claw/shared-utilities         | Build                                     | 1.0 s  | 0.5 s | 50%           | 2.00x   | Faster                   |
| @claw/shared-utilities         | Tests with coverage                       | 7.0 s  | 5.0 s | 29%           | 1.40x   | Faster                   |
| claw-agent-service             | Lint                                      | 1.0 s  | 11 s  | -950%         | 0.10x   | Slower alone, shared job |
| claw-agent-service             | Typecheck                                 | 1.0 s  | 9.5 s | -850%         | 0.11x   | Slower alone, shared job |
| claw-agent-service             | Build                                     | 3.0 s  | 5.1 s | -70%          | 0.59x   | Slower alone, shared job |
| claw-agent-service             | Tests with coverage                       | 28 s   | 12 s  | 57%           | 2.33x   | Faster                   |
| claw-audit-service             | Lint                                      | 1.0 s  | 18 s  | -1670%        | 0.06x   | Slower alone, shared job |
| claw-audit-service             | Typecheck                                 | 1.0 s  | 14 s  | -1270%        | 0.07x   | Slower alone, shared job |
| claw-audit-service             | Build                                     | 3.5 s  | 7.8 s | -123%         | 0.45x   | Slower alone, shared job |
| claw-audit-service             | Tests with coverage                       | 13 s   | 6.0 s | 54%           | 2.17x   | Faster                   |
| claw-auth-service              | Lint                                      | 1.0 s  | 13 s  | -1220%        | 0.08x   | Slower alone, shared job |
| claw-auth-service              | Typecheck                                 | 1.0 s  | 11 s  | -990%         | 0.09x   | Slower alone, shared job |
| claw-auth-service              | Build                                     | 3.0 s  | 6.1 s | -103%         | 0.49x   | Slower alone, shared job |
| claw-auth-service              | Tests with coverage                       | 71 s   | 16 s  | 77%           | 4.44x   | Faster                   |
| claw-chat-service              | Lint                                      | 1.5 s  | 17 s  | -1007%        | 0.09x   | Slower alone, shared job |
| claw-chat-service              | Typecheck                                 | 1.0 s  | 14 s  | -1260%        | 0.07x   | Slower alone, shared job |
| claw-chat-service              | Build                                     | 3.0 s  | 6.9 s | -130%         | 0.43x   | Slower alone, shared job |
| claw-chat-service              | Tests with coverage                       | 182 s  | 56 s  | 69%           | 3.25x   | Faster                   |
| claw-client-logs-service       | Lint                                      | 1.0 s  | 11 s  | -1000%        | 0.09x   | Slower alone, shared job |
| claw-client-logs-service       | Typecheck                                 | 1.0 s  | 8.0 s | -700%         | 0.13x   | Slower alone, shared job |
| claw-client-logs-service       | Build                                     | 3.0 s  | 5.1 s | -70%          | 0.59x   | Slower alone, shared job |
| claw-client-logs-service       | Tests with coverage                       | 5.5 s  | 5.0 s | 9%            | 1.10x   | Faster                   |
| claw-connector-service         | Lint                                      | 1.0 s  | 7.3 s | -630%         | 0.14x   | Slower alone, shared job |
| claw-connector-service         | Typecheck                                 | 1.0 s  | 5.5 s | -450%         | 0.18x   | Slower alone, shared job |
| claw-connector-service         | Build                                     | 2.0 s  | 3.9 s | -95%          | 0.51x   | Slower alone, shared job |
| claw-connector-service         | Tests with coverage                       | 27 s   | 6.0 s | 78%           | 4.50x   | Faster                   |
| claw-file-generation-service   | Lint                                      | 1.0 s  | 6.1 s | -510%         | 0.16x   | Slower alone, shared job |
| claw-file-generation-service   | Typecheck                                 | 0.5 s  | 4.0 s | -700%         | 0.13x   | Slower alone, shared job |
| claw-file-generation-service   | Build                                     | 1.5 s  | 3.2 s | -113%         | 0.47x   | Slower alone, shared job |
| claw-file-generation-service   | Tests with coverage                       | 8.0 s  | 8.0 s | 0%            | 1.00x   | Same                     |
| claw-file-service              | Lint                                      | 1.5 s  | 6.7 s | -347%         | 0.22x   | Slower alone, shared job |
| claw-file-service              | Typecheck                                 | 0.5 s  | 6.4 s | -1180%        | 0.08x   | Slower alone, shared job |
| claw-file-service              | Build                                     | 2.0 s  | 3.5 s | -75%          | 0.57x   | Slower alone, shared job |
| claw-file-service              | Tests with coverage                       | 56 s   | 31 s  | 44%           | 1.79x   | Faster                   |
| claw-frontend                  | Lint                                      | 2.5 s  | 33 s  | -1212%        | 0.08x   | Slower alone, shared job |
| claw-frontend                  | Typecheck                                 | 2.5 s  | 29 s  | -1060%        | 0.09x   | Slower alone, shared job |
| claw-frontend                  | Build                                     | 112 s  | 97 s  | 13%           | 1.15x   | Faster                   |
| claw-frontend                  | Tests with coverage (slowest of 4 shards) | 248 s  | 113 s | 54%           | 2.19x   | Faster                   |
| claw-health-service            | Lint                                      | 1.0 s  | 5.1 s | -410%         | 0.20x   | Slower alone, shared job |
| claw-health-service            | Typecheck                                 | 1.0 s  | 4.1 s | -310%         | 0.24x   | Slower alone, shared job |
| claw-health-service            | Build                                     | 1.0 s  | 1.7 s | -70%          | 0.59x   | Slower alone, shared job |
| claw-health-service            | Tests with coverage                       | 5.5 s  | 6.0 s | -9%           | 0.92x   | Slower                   |
| claw-image-service             | Lint                                      | 1.0 s  | 5.8 s | -480%         | 0.17x   | Slower alone, shared job |
| claw-image-service             | Typecheck                                 | 0.5 s  | 5.6 s | -1020%        | 0.09x   | Slower alone, shared job |
| claw-image-service             | Build                                     | 2.0 s  | 3.2 s | -60%          | 0.63x   | Slower alone, shared job |
| claw-image-service             | Tests with coverage                       | 18 s   | 8.0 s | 54%           | 2.19x   | Faster                   |
| claw-live-service              | Lint                                      | 2.0 s  | 17 s  | -740%         | 0.12x   | Slower alone, shared job |
| claw-live-service              | Typecheck                                 | 5.5 s  | 22 s  | -296%         | 0.25x   | Slower alone, shared job |
| claw-live-service              | Build                                     | 5.0 s  | 12 s  | -130%         | 0.43x   | Slower alone, shared job |
| claw-live-service              | Tests with coverage                       | 128 s  | 77 s  | 40%           | 1.66x   | Faster                   |
| claw-llamacpp-service          | Lint                                      | 1.0 s  | 5.6 s | -460%         | 0.18x   | Slower alone, shared job |
| claw-llamacpp-service          | Typecheck                                 | 1.0 s  | 3.7 s | -270%         | 0.27x   | Slower alone, shared job |
| claw-llamacpp-service          | Build                                     | 2.0 s  | 2.0 s | 0%            | 1.00x   | Same                     |
| claw-llamacpp-service          | Tests with coverage                       | 11 s   | 5.0 s | 55%           | 2.20x   | Faster                   |
| claw-memory-service            | Lint                                      | 1.0 s  | 8.2 s | -720%         | 0.12x   | Slower alone, shared job |
| claw-memory-service            | Typecheck                                 | 0.5 s  | 7.4 s | -1380%        | 0.07x   | Slower alone, shared job |
| claw-memory-service            | Build                                     | 2.0 s  | 3.3 s | -65%          | 0.61x   | Slower alone, shared job |
| claw-memory-service            | Tests with coverage                       | 17 s   | 6.0 s | 64%           | 2.75x   | Faster                   |
| claw-ollama-service            | Lint                                      | 1.0 s  | 8.6 s | -760%         | 0.12x   | Slower alone, shared job |
| claw-ollama-service            | Typecheck                                 | 1.0 s  | 6.4 s | -540%         | 0.16x   | Slower alone, shared job |
| claw-ollama-service            | Build                                     | 2.0 s  | 3.1 s | -55%          | 0.65x   | Slower alone, shared job |
| claw-ollama-service            | Tests with coverage                       | 8.0 s  | 9.0 s | -13%          | 0.89x   | Slower                   |
| claw-payment-service           | Lint                                      | 1.0 s  | 8.3 s | -730%         | 0.12x   | Slower alone, shared job |
| claw-payment-service           | Typecheck                                 | 1.0 s  | 7.2 s | -620%         | 0.14x   | Slower alone, shared job |
| claw-payment-service           | Build                                     | 2.0 s  | 4.1 s | -105%         | 0.49x   | Slower alone, shared job |
| claw-payment-service           | Tests with coverage                       | 32 s   | 8.0 s | 75%           | 3.94x   | Faster                   |
| claw-plugin-service            | Lint                                      | 1.5 s  | 7.2 s | -380%         | 0.21x   | Slower alone, shared job |
| claw-plugin-service            | Typecheck                                 | 1.5 s  | 6.0 s | -300%         | 0.25x   | Slower alone, shared job |
| claw-plugin-service            | Build                                     | 3.5 s  | 6.0 s | -71%          | 0.58x   | Slower alone, shared job |
| claw-plugin-service            | Tests with coverage                       | 27 s   | 12 s  | 55%           | 2.21x   | Faster                   |
| claw-research-service          | Lint                                      | 1.0 s  | 11 s  | -1040%        | 0.09x   | Slower alone, shared job |
| claw-research-service          | Typecheck                                 | 1.0 s  | 9.3 s | -830%         | 0.11x   | Slower alone, shared job |
| claw-research-service          | Build                                     | 2.5 s  | 5.2 s | -108%         | 0.48x   | Slower alone, shared job |
| claw-research-service          | Tests with coverage                       | 65 s   | 17 s  | 74%           | 3.82x   | Faster                   |
| claw-routing-service           | Lint                                      | 1.0 s  | 9.3 s | -830%         | 0.11x   | Slower alone, shared job |
| claw-routing-service           | Typecheck                                 | 1.0 s  | 8.7 s | -770%         | 0.11x   | Slower alone, shared job |
| claw-routing-service           | Build                                     | 3.0 s  | 5.2 s | -73%          | 0.58x   | Slower alone, shared job |
| claw-routing-service           | Tests with coverage                       | 46 s   | 12 s  | 74%           | 3.83x   | Faster                   |
| claw-security-watchdog         | Lint                                      | 1.0 s  | 9.9 s | -890%         | 0.10x   | Slower alone, shared job |
| claw-security-watchdog         | Typecheck                                 | 0.5 s  | 3.8 s | -660%         | 0.13x   | Slower alone, shared job |
| claw-security-watchdog         | Build                                     | 1.0 s  | 1.7 s | -70%          | 0.59x   | Slower alone, shared job |
| claw-security-watchdog         | Tests with coverage                       | 26 s   | 25 s  | 4%            | 1.04x   | Same                     |
| claw-server-logs-service       | Lint                                      | 1.5 s  | 11 s  | -653%         | 0.13x   | Slower alone, shared job |
| claw-server-logs-service       | Typecheck                                 | 0.5 s  | 7.6 s | -1420%        | 0.07x   | Slower alone, shared job |
| claw-server-logs-service       | Build                                     | 2.0 s  | 4.3 s | -115%         | 0.47x   | Slower alone, shared job |
| claw-server-logs-service       | Tests with coverage                       | 6.5 s  | 7.0 s | -8%           | 0.93x   | Slower                   |
| claw-thread-generation-service | Lint                                      | 1.0 s  | 6.6 s | -560%         | 0.15x   | Slower alone, shared job |
| claw-thread-generation-service | Typecheck                                 | 1.5 s  | 7.9 s | -427%         | 0.19x   | Slower alone, shared job |
| claw-thread-generation-service | Build                                     | 3.0 s  | 4.5 s | -50%          | 0.67x   | Slower alone, shared job |
| claw-thread-generation-service | Tests with coverage                       | 32 s   | 11 s  | 66%           | 2.91x   | Faster                   |
| claw-threads-service           | Lint                                      | 1.0 s  | 7.8 s | -680%         | 0.13x   | Slower alone, shared job |
| claw-threads-service           | Typecheck                                 | 1.0 s  | 4.9 s | -390%         | 0.20x   | Slower alone, shared job |
| claw-threads-service           | Build                                     | 2.5 s  | 4.5 s | -80%          | 0.56x   | Slower alone, shared job |
| claw-threads-service           | Tests with coverage                       | 45 s   | 11 s  | 76%           | 4.09x   | Faster                   |
| claw-workspace-service         | Lint                                      | 1.5 s  | 8.7 s | -480%         | 0.17x   | Slower alone, shared job |
| claw-workspace-service         | Typecheck                                 | 1.0 s  | 7.1 s | -610%         | 0.14x   | Slower alone, shared job |
| claw-workspace-service         | Build                                     | 3.0 s  | 4.1 s | -37%          | 0.73x   | Slower alone, shared job |
| claw-workspace-service         | Tests with coverage                       | 54 s   | 11 s  | 79%           | 4.86x   | Faster                   |

## 8. Proof that nothing was weakened

| Check                                     | Result                                                                                                                                              |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub `CI`, full matrix                  | Eight full runs, every job that ran passed. `Changed-lines coverage` is skipped because it runs on pull requests only, as on `main`                 |
| GitHub `ai-native-os`                     | Every job passed on the final code. Before that, its advisory tooling tests failed on every run because of a mistake on this branch; see section 10 |
| Test counts                               | Equal in every workspace (table below)                                                                                                              |
| Converted test suites                     | Compared test by test with the old setup in at least three shuffled runs each; frontend in eight                                                    |
| Coverage                                  | Thresholds unchanged; every suite meets them; frontend coverage is equal within 0.01 of a point (87.19% of lines)                                   |
| Lint rules                                | 247 fixtures and the real source compared between ESLint and Oxlint; only the differences in section 9 remain                                       |
| Lint warnings                             | The baseline file is unchanged                                                                                                                      |
| Service builds                            | 18,146 output files byte-identical                                                                                                                  |
| Frontend build                            | Same routes, files and bytes with and without the cache in five change scenarios, apart from per-build keys, logs and the order of keys             |
| CodeQL                                    | The four jobs report the same four accepted findings as the single job on `main`                                                                    |
| Architecture, knowledge and tooling tests | 1,537 passed, 3 skipped, 0 failed                                                                                                                   |
| Production images                         | All 24 built and scanned on GitHub                                                                                                                  |
| Secrets                                   | gitleaks over every commit before each push: none found                                                                                             |
| Hooks                                     | No commit or push skipped a hook                                                                                                                    |

| Workspace                      | Tests, before        | Tests, after         |
| ------------------------------ | -------------------- | -------------------- |
| @claw/shared-auth              | 97 passed (97)       | 97 passed (97)       |
| @claw/shared-constants         | 35 passed (35)       | 35 passed (35)       |
| @claw/shared-entitlements      | 184 passed (184)     | 184 passed (184)     |
| @claw/shared-rabbitmq          | 29 passed (29)       | 29 passed (29)       |
| @claw/shared-settings          | 124 passed (124)     | 124 passed (124)     |
| @claw/shared-settings-nest     | 148 passed (148)     | 148 passed (148)     |
| @claw/shared-types             | 87 passed (87)       | 87 passed (87)       |
| @claw/shared-utilities         | 1464 passed (1464)   | 1464 passed (1464)   |
| claw-agent-service             | 1176 passed (1176)   | 1176 passed (1176)   |
| claw-audit-service             | 533 passed (533)     | 533 passed (533)     |
| claw-auth-service              | 4774 passed (4774)   | 4774 passed (4774)   |
| claw-chat-service              | 7226 passed (7226)   | 7226 passed (7226)   |
| claw-client-logs-service       | 87 passed (87)       | 87 passed (87)       |
| claw-connector-service         | 1002 passed (1002)   | 1002 passed (1002)   |
| claw-file-generation-service   | 254 passed (254)     | 254 passed (254)     |
| claw-file-service              | 2123 passed (2123)   | 2123 passed (2123)   |
| claw-frontend                  | 14838 passed (14838) | 14838 passed (14838) |
| claw-health-service            | 136 passed (136)     | 136 passed (136)     |
| claw-image-service             | 645 passed (645)     | 645 passed (645)     |
| claw-live-service              | 5356 passed          | 257 skipped (5613)   | 5356 passed | 257 skipped (5613) |
| claw-llamacpp-service          | 242 passed (242)     | 242 passed (242)     |
| claw-memory-service            | 336 passed (336)     | 336 passed (336)     |
| claw-ollama-service            | 313 passed (313)     | 313 passed (313)     |
| claw-payment-service           | 1185 passed (1185)   | 1185 passed (1185)   |
| claw-plugin-service            | 2156 passed (2156)   | 2156 passed (2156)   |
| claw-research-service          | 2833 passed (2833)   | 2833 passed (2833)   |
| claw-routing-service           | 2561 passed (2561)   | 2561 passed (2561)   |
| claw-security-watchdog         | 3183 passed          | 10 skipped (3193)    | 3183 passed | 10 skipped (3193)  |
| claw-server-logs-service       | 126 passed (126)     | 126 passed (126)     |
| claw-thread-generation-service | 1441 passed (1441)   | 1441 passed (1441)   |
| claw-threads-service           | 1515 passed (1515)   | 1515 passed (1515)   |
| claw-workspace-service         | 1761 passed (1761)   | 1761 passed (1761)   |

## 9. Compatibility and fallbacks

| Topic                                                                              | What happens                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prefer-optional-chain`                                                            | Oxlint disagrees with typescript-eslint in 18 places (10 only ESLint reports, 8 only Oxlint). It is a warning, not an error. Each place is listed in the parity allow-list (replaced on 2026-12-17 by `tools/lint/reviewed-warnings.json`, ADR-310) |
| `no-restricted-syntax`, `unicorn/no-for-each`, `import-x/no-useless-path-segments` | Oxlint has no native version, so the original ESLint rules run inside it as a plugin                                                                                                                                                                |
| `eslint-plugin-security`, the architecture plugin                                  | Also run inside Oxlint as plugins                                                                                                                                                                                                                   |
| ESLint packages                                                                    | Still installed: they supply those rules and the comparison tool                                                                                                                                                                                    |
| TypeScript 6.0.3                                                                   | Still installed for typescript-eslint                                                                                                                                                                                                               |
| Import-path step                                                                   | If a `tsconfig` has a shape the new step cannot handle, the build falls back to the old program                                                                                                                                                     |
| Turbopack                                                                          | Not used for production builds. `main` tried it on 2026-10-27 and reverted it because a Google font failed to load on GitHub                                                                                                                        |

## 10. Trade-offs, regressions and bottlenecks

1. **Memory.** The frontend suite peaks at 15.5 GB (16.9 GB with coverage) instead of about 3.8 GB, and the largest
   service suite at about 6 GB instead of 2.5 GB. Memory grows with the number of threads. On a smaller machine, run the
   tests with `--maxWorkers=4`. GitHub's runners have fewer threads and passed every time.
2. **Shared test processes can leak state between files.** The clean-up step restores environment, globals, timers,
   mocks and modules. A new kind of leak would show as a test that passes alone and fails in the suite.
3. **One live-service test failed once** in about 20 local runs under heavy load ("stores nothing when the caller has
   gone", a one-second wait). It passed in every later local run and in all six GitHub runs. The cause is not proven.
4. **Repeat linting is slower** for the whole-repository gate, as section 1 says.
5. **GitHub typecheck lost its cache.** It is not on the longest path, so the run is not longer for it.
6. **CodeQL partitions** do not follow a data flow from one partition into another. Services only share code through
   the packages, which all four scan; the few other imports that cross are pinned in a test.
7. **The kept frontend cache** also keeps Next.js server-action and preview keys for up to 14 days on a developer machine.
   GitHub and Docker builds still start cold.
8. **What limits GitHub now:** the setup job that every check waits for, the 20-job limit, and the slowest CodeQL job.
   More frontend test shards would not help.

9. **A mistake made and fixed here.** The tooling-tests job was given a shortened git history to save time. One test needs
   the full history and failed on every GitHub run until commit `21df36624` restored it. The job is advisory, so the
   workflow stayed green while it failed. `main` has the same blind spot: an advisory failure there shows only if
   someone opens the run.

## 11. Problems found on `main`

Both were in the `main` commit this experiment started from.

1. **Skipped checks.** A file with a non-English letter in its name, such as `café.ts`, or a renamed file could pass the
   local gates without being checked. Fixed on this branch. The same weakness remains in
   `tools/deps/no-downgrade.mjs`, `tools/security/audit-fix.mjs` and `scripts/hooks/restore-stash.sh`.
2. **A new `semver` advisory** (GHSA-rfgr-cjwv-66j6, moderate, development tools only) failed the dependency check. Fixed on
   this branch by moving to 6.3.2. Other work has since fixed it on `main` too.

## 12. No-merge evidence during the experiment

Checked through the GitHub API on 2026-12-16, before the last update of this report.

| Item                           | Evidence                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| Branch                         | `experiment/native-toolchain-performance`                                                        |
| `main` at the start            | `6f4e3c21c01295bea5fbc1819c17a07b9d747377` (v1.300.3)                                            |
| `main` at the end              | `13b972870471f08c01aa0cd55864d743f1de35d6` (v1.301.1)                                            |
| What moved `main`              | 22 commits of unrelated work (chat, research, speech and two releases). None is from this branch |
| Reachable from `main`?         | No. GitHub reports the branches as diverged, with the starting commit as their last common one   |
| Pull requests from this branch | None, open or closed. None of its commits is in any pull request                                 |
| Deployments from this branch   | None. Only `CI` and `ai-native-os` ran. The release workflow acts only on `main`                 |

Commits, oldest first. The last update of this report comes after them.

| Commit      | Subject                                                                     |
| ----------- | --------------------------------------------------------------------------- |
| `ea98a88bb` | fix(gates): see renamed and non-ascii paths and read git in batches         |
| `f2788f984` | build(tooling): lint with oxlint and build with native typescript 7         |
| `d9f194091` | test(tooling): share vitest workers between spec files                      |
| `796589d55` | test(tooling): split slow tool tests so they run side by side               |
| `0414f6032` | ci: one check per job with required and advisory checks apart               |
| `7f853b751` | build(frontend): track the script that clears the old build output          |
| `0da13b86a` | build(deps): move semver 6 to the patched release                           |
| `6d7ec69e6` | test(tooling): keep the old test setup where sharing workers gained nothing |
| `29115692b` | docs: name the split lint and typecheck jobs everywhere                     |
| `7c3078bb8` | docs: report the performance lab results                                    |
| `21df36624` | ci: give the tooling tests their full git history back                      |

| GitHub run                   | Commit      | Result                                                 | Start to finish |
| ---------------------------- | ----------- | ------------------------------------------------------ | --------------- |
| 49866783759, attempts 1 to 3 | `0da13b86a` | Passed, 79 jobs                                        | 394, 398, 351 s |
| 49878829602, attempts 1 to 3 | `29115692b` | Passed, 55 jobs                                        | 284, 299, 342 s |
| 49883829690                  | `7c3078bb8` | `CI` passed                                            | not timed       |
| 49886097783 and 49886097807  | `21df36624` | `CI` and `ai-native-os` passed, advisory jobs included | not timed       |

## 13. Adoption

The experiment closed with **EXPERIMENT COMPLETE — NO MERGE — NO DEPLOYMENT.** The owner then asked for the branch to be
brought up to date, merged and released. `main` was merged in at `13b972870` (v1.301.1). Its new work was checked with the
new tools in the four workspaces it changed: 27,291 tests passed (chat 7,254, file 2,207, research 2,904, frontend 14,926),
typecheck and lint passed, and both linters reported the same findings apart from the reviewed differences.

Watch the shared test processes for a few weeks: a failure that depends on file order points there first.
