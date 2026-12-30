# Ollama Cloud retirements of 2027-01-07

Date: 2026-12-30. Asked by: the owner. Decision: [ADR-338](../13-adr/adr-338-a-retired-model-pick-moves-to-its-successor.md).

Before: five models the provider closes on 2027-01-07 were picked in threads, helper roles, the router chain seed,
two policy versions and several defaults.
After: stored picks move to successors by migration, a sent old name is redirected from the date, and defaults name
live models.

| Retired                                             | Successor           |
| --------------------------------------------------- | ------------------- |
| glm-5.2, kimi-k2.7-code, kimi-k2.6, muse-spark-open | glm-5.4             |
| deepseek-v4-pro                                     | deepseek-v4.1-flash |

Business: paying users keep a working chat on the date.
Product: no error and no dead pick; the answer names the model that wrote it.
Technical: see the ADR and [the runbook](../11-runbooks/vendor-shutdowns.md).
Tests: see [the QA record](../qa-evidence/2026-12-30-ollama-january-retirements.md). Not run live.
