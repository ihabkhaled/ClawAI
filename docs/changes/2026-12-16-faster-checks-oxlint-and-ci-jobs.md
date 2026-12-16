# Faster checks: Oxlint, shared test processes, one check per GitHub job (2026-12-16)

1. **What.** The performance lab branch is merged: Oxlint replaces ESLint in the gates, most test suites share worker processes, and
   GitHub runs one check per job with required and advisory checks kept apart.
2. **Why.** A full GitHub check took about 14 minutes, and one failed step hid the checks after it.
3. **Now.** The same check takes about 5 minutes. Same tests, same coverage floors, same lint rules.
4. **Fixed on the way.** Files with non-English names, and some renamed files, could skip the local gates.
5. **Cost.** A full local frontend test run peaks at about 15.5 GB of memory. Linting again with nothing changed is slower.
6. **Not done.** The same file-name weakness remains in `tools/deps/no-downgrade.mjs`, `tools/security/audit-fix.mjs` and
   `scripts/hooks/restore-stash.sh`.
7. **Product.** No screen, API or database changed.
8. **Decision and numbers.** [ADR-306](../13-adr/adr-306-oxlint-shared-test-processes-and-one-check-per-job.md),
   [report](../../PERFORMANCE-LAB-REPORT.md).
