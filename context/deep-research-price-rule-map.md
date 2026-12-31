# Deep research: where the second price rule lives

Built, not in use (2026-12-30). Why: [ADR-347](../docs/13-adr/adr-347-a-new-deep-research-price-rule-lands-dark-behind-version-fences.md).
Operating it: [runbook](../docs/11-runbooks/runbook-deep-research-price-rule.md). Jobs that run today follow ADR-307 and ADR-311.

`auth` = `apps/claw-auth-service/src/modules/deep-research-allowance`, `research` =
`apps/claw-research-service/src/modules/deep-research`.

| Piece                                       | Where                                                                                                                    | Used by a flow today |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| Price, cap, charge, option lines            | `auth/utilities/deep-research-price-policy.utility.ts`                                                                   | no                   |
| Who may start, how it is paid, money limits | `auth/utilities/deep-research-start-policy.utility.ts`                                                                   | no                   |
| Reading the terms and limits from settings  | `auth/utilities/deep-research-price-rule.utility.ts`, `deep-research-limits.utility.ts`                                  | no                   |
| Version of a new job, refusal to keep money | `auth/services/deep-research-price-policy.service.ts`                                                                    | yes                  |
| Versions an image runs                      | `auth/constants/deep-research-price-policy.constants.ts`, `research/constants/deep-price-policy.constants.ts`            | yes, only 1          |
| Job filters that skip an unknown rule       | `research/utilities/deep-price-policy.utility.ts`                                                                        | yes                  |
| Refusal without a funding grant             | chat-service `chat-messages/utilities/deep-research-funding.utility.ts`                                                  | yes                  |
| Report paid by the job: reserve, grants     | `research/services/deep-report-funding.service.ts`, `repositories/research-job-report-charge.repository.ts`              | no                   |
| Report paid by the job: calls, length       | chat-service `managers/deep-research-report-funding.manager.ts`, `utilities/deep-research-report-budget.*`               | no                   |
| Starting, ending and showing a wallet job   | `auth/services/deep-research-wallet.service.ts`, `auth/utilities/deep-research-wallet.utility.ts`                        | no                   |
| Quote and options on sale (none listed)     | `auth/utilities/deep-research-quote.utility.ts`, `auth/settings/deep-research-option.settings.ts`                        | no                   |
| Topping up a running job                    | `auth/services/deep-research-extension.service.ts`, `auth/repositories/deep-research-extension.repository.ts`            | no                   |
| Charges of refused top-ups that landed late | `auth/services/deep-research-top-up-sweeper.service.ts`                                                                  | runs, finds nothing  |
| The platform's monthly limit under one lock | `research/utilities/deep-platform-money.utility.ts`                                                                      | yes, for starts      |
| A cap for each option while the job runs    | `research/repositories/research-job-charge.repository.ts` (`lineHasRoom`)                                                | no                   |
| Searches of an option, base share           | `research/managers/deep-job-options.manager.ts`, `utilities/deep-option-work.utility.ts`                                 | no                   |
| Video option (transcripts, not frames)      | `research/managers/deep-job-video.manager.ts`                                                                            | no                   |
| Second review of a report                   | chat-service `managers/deep-research-second-review.manager.ts`; research holds it on its own line                        | no                   |
| Pause screens: add money, finish now        | web `deep-research-pause-controls.tsx`, `use-deep-research-pause.ts`; range from auth's money view                       | shows nothing        |
| Picker on the start page                    | web `deep-research-option-list.tsx`, `use-deep-research-options.ts`                                                      | shows nothing        |
| Why a job ended, what each part did         | `research/utilities/deep-job-settlement.utility.ts` (`settleDecisionOf`), `deep-job-money.utility.ts`                    | no                   |
| Money and pause on the job view             | `research/services/deep-job-money.service.ts`, `pauseOf`; amounts come from auth `internal/deep-research/money`          | no                   |
| Shared types                                | `packages/shared-types` `deep-research-pricing.*`                                                                        | types only           |
| Report days per plan                        | `auth/settings/deep-research-retention.settings.ts`                                                                      | no                   |
| Report days frozen for one job              | `auth/utilities/deep-research-retention.utility.ts`, column `report_retention_days`                                      | no                   |
| Expiry date, hiding and cleanup of a report | `research` `research-job.repository.ts` (`stampReportExpiry`, `emptyExpired`), `readableJob`                             | yes, every job       |
| Pause states and their words                | research `DeepJobPauseManager`, `ResearchJobPauseRepository`; web reads them                                             | no                   |
| Pause by the owner (switch off)             | research `DeepJobDecisionsService.pause/resume`, `utilities/deep-owner-pause.utility.ts`; `research.deepJob.ownerPause*` |                      |
