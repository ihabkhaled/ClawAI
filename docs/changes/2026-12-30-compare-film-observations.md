# Compare and Judge: four more things seen while filming

Date: 2026-12-30. Seen while recording the Judge and Compare promo videos. Evidence:
[QA record](../qa-evidence/2026-12-30-compare-film-observations.md).

| Before                                                                              | After                                         |
| ----------------------------------------------------------------------------------- | --------------------------------------------- |
| With Critic off, the judge was told "Score: 1, No issues found" and quoted a critic | It is told no critic was requested            |
| The in-thread Compare dialog read "1 Models"                                        | "Models: 1" (label and number, no plural)     |
| A card still waiting showed "0 tokens" and "Cost unavailable"                       | Neither shows until there is something to say |
| A provider that sent its answer in one burst showed a rate such as "52000.0 tok/s"  | No rate under 500 ms of text                  |
| A live lane card showed `models/<id>`                                               | The id alone, as on the result cards          |

Left as they are:

- Without a judge, "Best response" is still a formula over length, latency and output tokens (ADR-116 keeps it). Renaming
  or removing it is a product decision.
- One card showed 704 ms for 1,045 tokens. It was not checked against server data and not reproduced.
- `/api/v1/ollama/models` and `/api/v1/llamacpp/catalog` answered 502 on a thread page. Local models are not deployed.
