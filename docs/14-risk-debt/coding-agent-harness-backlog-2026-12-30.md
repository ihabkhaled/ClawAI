# Pending work: coding agent harness and the 27 to 30 December batch

Written 2026-12-30. Review when an item ships. "Not built" was checked in the code on that day unless it says
otherwise. Requirements: [requirements register](../02-business-product/requirements-register.md).

## Planned, not built

| Item                                             | What                                                                                                                  | Checked                                    | Risk                                 |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------ |
| Effort reaches the model                         | Effort sets only the run budget; the run start schema has no effort field                                             | yes                                        | high (billing, migration)            |
| Token streaming for agent answers                | The answer arrives as one `model.delta` at the end                                                                    | yes                                        | high (settlement, journal)           |
| Judge picker in Compare + Judge                  | The judge is still the first ticked model (`modelKeys[0]`)                                                            | yes                                        | low                                  |
| Pasted links in agent runs                       | `AGENT` is not a media link surface                                                                                   | yes                                        | medium (outside text in a write run) |
| Saved context and huge attachments in agent runs | Not called from the agent loop                                                                                        | no, from the 2026-12-29 study              | medium                               |
| Progress before and between model turns          | Planned run events                                                                                                    | no                                         | low to medium                        |
| Composer cleanup                                 | The rest of the 2026-12-29 options audit (context choices in Agent mode, slash commands in Chat and Compare, Dictate) | no; 1.176.0 to 1.179.0 changed parts of it | low                                  |

Connected apps in agent mode are not recommended without a security review (outside text plus file writes).

## Built, not yet proven

- The request helper and the speed modes: no live or paid run is recorded.
- The watchdog log snapshot: the internal window route was never called on a running stack, and no e2e spec covers it.
- Device attack block: no curl or e2e run is recorded.
- The QA records of 28 and 29 December are mostly `PARTIAL`, with commit fields not filled in.

## Effort (ADR-340)

- No live or paid call has proved any level; the model value table is from public documentation.
- Gemini native and non-Messages Anthropic paths cannot carry a level.
- The agent's Model effort control does not hide while the server switch is off.
- Not built: a per-plan cap, a per-thread default, a composer chip for a kept raised level, an e2e spec for the picker.
