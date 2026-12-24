# Chat service: connected apps (platform tools) in chat

Companion to [service-guide-chat.md](service-guide-chat.md). It covers what a turn that uses a connected app (GitHub,
Jira and the rest) does in chat. Code: `apps/claw-chat-service/src/modules/chat-messages`. Faults found live:
[platform live checks, 2026-12-24](../qa-evidence/2026-12-24-platform-live-checks.md).

## The user's model stays (file-worded requests)

- **Before:** "add a file and commit it" stepped aside from the document maker, then took the admin's first chat
  writer, even when the user had picked a model.
- **After:** `withoutFileRouting` takes `payload.fileWriter` (the manual pick) first. No pick: the admin's first writer.

## Gateway models get the tools (OpenRouter and the preset vendors)

- **Why:** only the agent lane set `nativeToolsProven`, so chat dropped the whole catalogue for these vendors.
- **After:** `PluginToolLoopManager` asks `RuntimeV2ToolLaneService.nativeFlags` (catalog row, or a remembered
  refusal). `routeProviderCall` is the one place every surface passes, so all of them behave alike.
- **Refusal:** a vendor that refuses function tools is remembered (per process, shared with the agent lane) and asked
  once more without them, on its own hold. The answer carries the `PLUGIN_NO_TOOLS` notice.

## "No change ran" is stated by the server

- **Why:** answers reported commits that never happened. A prompt line alone does not stop that.
- **After:** the assistant message carries `metadata.platformNoChange: true` when the turn's own tool records show no
  change: no call that is not a READ succeeded, has an unknown result, or was already made for the same request
  (`utilities/platform-change.utility.ts`). The answer's words are never read, so it is the same in every language.
  The model is also told to report a change only from a tool result of this turn.
- **Where:** chat and Compare lanes (`buildPluginMetaPart`), labs (`taintMetaPart`).
- **Limit:** a tool its server marks as a change but that only reads (Atlassian `executeread`) counts as a change, so
  no mark is put.
- **Screen:** `readPluginNotices` turns the key into the line `pluginChat.notices.noChangeRan` under the answer, after
  any other notice. Compare's live lane cards show no plugin timeline at all, so the line shows in the thread view.

## A model that says nothing after its tools

- **Why:** `gemini-2.5-flash-lite` returned zero tokens after a tool result (production logs, 2026-12-24). The empty
  reply failed the candidate, and the whole turn ran again on a model about 15 times dearer.
- **After:** the same model is asked once more, tools switched off, told to answer from the results. It costs one more
  metered call on the same model. Empty again: the fallback chain runs as before. After Stop no second call is made.
  Neither this second ask nor the one after a refusal can run a tool: the first has tool choice `NONE`, the second
  sends no tools, and calls in a final answer are dropped.

## AUTO web research stays off on a connected-app turn

- **Why:** a private repository or project name must not go to a search vendor by itself.
- **Rule:** `keepsOffTheWeb` (`chat-messages.service.ts`), used by normal chat and by the research gate of Compare and
  every lab (rules/59). `AUTO` research is off when:
  - an app is mentioned with `@`; or
  - an app is connected and the message names it (a whole word), has a repository word (repo, commit, pull request, in
    the languages of `private-work.constants.ts`), or an issue, ticket, branch, release, tag, workflow or pipeline
    that the message calls the user's own ("my", "our") or names by number or key (`#12`, `SCRUM-3`); or
  - the last answer in the thread used a connected app.
- **A link the user wrote** keeps research on, so the page is still read.
- **Ordinary questions keep research:** "latest release of Node", "news from the committee", "a known issue with
  Windows" name none of the above.
- **A search the model promises** after such an answer is not made under `AUTO` (`gatePromisedSearch`).
- **Always runs:** research the user asks for (Search, Deep research and so on).
- **Limits:** this reads words and history, not the planner's verdict (the planner runs after routing), so a private
  name in a message with none of these signals still reaches `AUTO` research. An app whose name is an everyday word
  (Make, Monday) keeps `AUTO` research off for a user who connected it whenever that word is used. A project named only
  by its own name is not recognised.

## How to check

- Specs: `plugin-tool-loop.platform-truth`, `platform-turn-model-pick`, `connected-app-auto-research`,
  `chat-execution-native-tools.manager` (OpenRouter case), and in the frontend `plugin-call.utility`.
- Live: pick an OpenRouter model and ask a connected app to read a file (input tokens include the tools; a card shows).
  Ask for a change and refuse it: the stored answer has `platformNoChange`.
- Logs: `refused function tools`, `AUTO skipped ... connected app`, and no `has no known native tool surface`.
