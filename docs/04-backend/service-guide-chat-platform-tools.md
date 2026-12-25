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

## An app with several products is named by each of them

- **Why:** "Use Jira: what is the summary of SCRUM-4?" did not match "Atlassian (Jira, Confluence, Bitbucket)", so the
  turn got no tools and the words went to web search (live check, 2026-12-24).
- **Before:** only the whole name or the slug named an app.
- **After:** the part before the bracket and each comma-separated word inside it name it too, as whole words
  (`utilities/platform-names.utility.ts`): Jira, Confluence, Bitbucket, Lucidchart, Lucidspark and so on. Edition words
  in a bracket (live, remote, sandbox) name nothing. Used by the planner's pre-check, the AUTO research gate and the
  file-work step-aside, so every chat mode behaves alike.
- **Limit:** a product word that is also an everyday word counts whenever it is used, as single app names already do.

## A failed read is stated by the server

- **Why:** a read ended in an error and the answer still gave a status as fact (live check, 2026-12-24).
- **Before:** the model was only told the tool did not run.
- **After:** for a read, the tool result also says the data could not be read and that nothing from it may be stated.
  The assistant message carries `metadata.platformReadFailed: true` when a read failed (or was refused) and no call of
  the same tool in a later round read it: another read of the same round is not a retry. Set for chat, Compare and
  the labs, like `platformNoChange`.
- **Limit:** an instruction does not force a model. The screen does not show a line for the new key yet. A later read
  of a different item by the same tool counts as the retry.

## A wrong tool name or id goes back to the model

- **Why:** a model mistyped the target id and the Compare lane ended with a raw "unknown target" error.
- **After:** nothing runs, the model is told what was wrong and calls again (each time a metered call), as often as the
  admin setting `chat.pluginCallCorrectionsPerTurn` allows (2, 0 to 5, live). Then no tool may be called (a call sent
  anyway is dropped), it answers from what it has, and the answer carries `PLUGIN_LIMIT_REACHED`.
- **A change runs once and is approved once:** the wrong call never reached the app, so no card was shown for it.
- **The note is fixed words** (`PLUGIN_CALL_REFUSED_TEXT`) and goes with that one retry only. It never quotes the refused
  call, whose text may come from an app's result, and a later round does not read "call it again" after the change ran.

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
- **A link the user wrote** does not lift the rule. Normal chat opens that link and nothing else: no planner, no search
  (`linksOnly`). Compare and the labs do no `AUTO` research on such a turn. Before, a link sent the whole message to
  web search.
- **Ordinary questions keep research:** "latest release of Node", "news from the committee", "a known issue with
  Windows" name none of the above.
- **A search the model promises** after such an answer is not made under `AUTO` (`gatePromisedSearch`), also when the
  app's tools were not offered for that message.
- **Always runs:** research the user asks for (Search, Deep research and so on).
- **Limits:** this reads words and history, not the planner's verdict (the planner runs after routing), so a private
  name in a message with none of these signals still reaches `AUTO` research. If plugin-service does not answer, no app
  counts as connected and the rule does not apply. An app whose name is an everyday word (Make, Monday, Lucid) keeps `AUTO` research off for a user who connected it whenever that word is used. A project named only
  by its own name is not recognised.

## A named tool of an attached app keeps the turn (2026-12-25)

- **Before:** with an app attached, "use create_diagram and give me the edit link" or "use transformation_builder on
  `<address>`" went to the file maker, which answered about a file ("Which file should I use?") and called no tool.
- **After:** when the message holds the identifier of a tool of an attached app, the file step steps aside and the app's
  tools get the turn (`file-turn/utilities/named-app-tool.utility.ts`). A hyphen counts as an underscore.
- **Why it is narrow:** only names with an underscore count ("validate" and "search" are everyday words), a word with a
  file extension is a file, and a message whose words ask for a document ("a PDF about create_diagram") still makes
  it. plugin-service is asked only when an app is attached and such a word is there; if it does not answer, file work
  goes on as before.

## An attached app named with "with" or "using" keeps the turn (2026-12-25)

- **Before:** with an app attached and no tool named, "resize this address with ImageKit" or "draw a flowchart with
  draw.io" often went to the file maker (6 of 12 such wordings on claw-ai.co), which also read "draw.io" as a web link.
- **After:** when with, using, use, via, through, in or ask (in Arabic: باستخدام, بواسطة, عبر, استخدم, في, اطلب من and the like) stands right
  before the name of an app attached to the message, the app gets the turn
  (`file-turn/utilities/asks-with-attached-app.utility.ts`). No model call. Normal chat, Compare and the labs alike.
- **File work stays** when the words ask for a PDF, Word, Excel, PowerPoint, zip or epub, when a file is attached or a
  stored file is meant, when the message says not to use the app, or when no app is attached. A picture or a text
  format goes to the app when it is named this way.
- **Picture, diagram, video and audio makers follow the same rule** (attached-app-turn): chat sends
  `attachedAppTurn` on `message.created`, routing then starts no image or file maker, and the chat model is offered
  no media tool and gets no keyword re-route to a video or image maker. A maker the user picked by hand stands.
  The cue words cover English, Arabic, Persian, French, Spanish, German, Italian, Portuguese and Russian. Hindi,
  Japanese, Thai and Chinese need no cue word: the app's name touching a letter of the script hands the work over,
  unless the words next to it say "about", "of" or "do not use".
  "In Canva" and "ask Canva to ..." hand the work over in all 13 languages. The app's style, colours, logo or look
  ("in Canva style", `APP_LOOK_AFTER`) and a picture about the app keep our maker, as does "Canva, draw ...".
  "without", "no Canva", "instead of using" and their French, Spanish, Italian, Portuguese and German words keep it too.
  An app named only to be refused ("with no Canva", "don't draw it in Canva", and the same in the other languages)
  keeps the maker (`APP_REFUSED_BEFORE`, `APP_REFUSED_AFTER`); a negation about something else does not.
  Work the user takes to the app later ("a banner I can post in Canva later", "I want to use it in Canva") keeps the
  maker too (`APP_USER_DOES_IT`, `APP_USED_LATER_AFTER`).
  An app is named by its full label, a bracketed name, or its first word; a first word that is a vendor, a model or
  everyday English ("Google Drive", "Microsoft Teams", "Open ...") never counts on its own (`APP_SHARED_WORDS`).
  During a rollout an old routing-service ignores `attachedAppTurn` and can still start a maker; that lasts only the
  minutes of the rollout and is accepted.

## How to check

- Specs: `plugin-tool-loop.failed-calls`, `lab-plugin-card-stop.chokepoint`, `research-orchestrator.manager`, `platform-app-names`, `plugin-tool-loop.platform-truth`, `platform-turn-model-pick`, `connected-app-auto-research`,
  `chat-execution-native-tools.manager` (OpenRouter case), and in the frontend `plugin-call.utility`.
- Live: pick an OpenRouter model and ask a connected app to read a file (input tokens include the tools; a card shows).
  Ask for a change and refuse it: the stored answer has `platformNoChange`.
- Logs: `refused function tools`, `AUTO skipped ... connected app`, and no `has no known native tool surface`.

## The permission card outside the web app (2026-12-25)

The coding agent's chat panel shows the same consent request: see
[Runtime V2 cases](service-guide-chat-runtime-v2-cases.md). The wait of every card is the setting
`chat.pluginApprovalMaxWaitSeconds` (150, 15 to 150; before: the constant `PLUGIN_CONSENT_MAX_WAIT_MS`, 150 s).
