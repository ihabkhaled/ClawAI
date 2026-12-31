# Security dependency bumps: js-yaml, minimatch, tar

Date: 2026-12-30. Commits `aad9228089` and `a1342e38f4`. Lockfile, plus the `minimatch` override floor.

| Package     | Advisory              | Change                                                    |
| ----------- | --------------------- | --------------------------------------------------------- |
| `js-yaml`   | `GHSA-2xrw-5p2q-h55j` | Moved to 4.3.3                                            |
| `minimatch` | `GHSA-p9q2-3w37-w9wr` | Override floor raised to 11.0.25                          |
| `tar`       | `GHSA-h4px-73qx-fmc4` | Lockfile holds the patched release; `tar` has no override |

The coding agent took the same `js-yaml` fix in its 1.188.0. Override rules: the
[build system](../08-runtime-devops/build-system.md).
