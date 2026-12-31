# A live Compare run keeps each model's words apart

Date: 2026-12-30. Services: chat-service, web app. Commit `2a7c1c1e80`. Seen while filming.

| Before                                                         | After                                      |
| -------------------------------------------------------------- | ------------------------------------------ |
| Every model streamed into one bubble, the words glued together | Each model's text stays under its own name |
| Result cards did not follow the order the models were picked   | They follow the pick order                 |
| Model names were cut to `models/...`                           | The whole model id is shown                |

Details: "Live text and card order of a multi-model run" in the
[chat service guide](../04-backend/service-guide-chat.md). Proof:
[QA record](../qa-evidence/2026-12-30-compare-live-lanes.md).
