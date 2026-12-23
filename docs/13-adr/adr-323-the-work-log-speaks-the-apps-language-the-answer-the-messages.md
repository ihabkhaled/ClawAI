# ADR-323: The work log speaks the app's language, the answer the message's

- Status: Accepted
- Date: 2026-12-23

## Context

The work log above an answer has fixed lines, worded by the page in the app's language, and lines a small planning model
writes ("thinking" and "narration"). The model was only told "in the user's language" and also read the earlier
conversation and saved memories. The server never knew the app's language. On the live site an English message on an
English page got Arabic lines after Arabic turns, and "latest iphone price" got a French line with no history at all.
The answer had the same weakness: an English message after Arabic turns was answered in Arabic.

## Decision

- **Every line of the work log is in the language the app is shown in**, whatever language the message is in. One panel,
  one language.
- **The answer is in the language of the user's newest message.** When its words show no language (a product name, a
  number), the language the user wrote earlier in the chat, then the app's, then English when the client named none.
- The page sends its language in `Accept-Language` with every request. `AppLanguageInterceptor` keeps it for the whole
  request, so every chat surface gets it without passing it along, and it is stored on the user message
  (`metadata.appLanguage`) for the answer, which runs on another replica.
- Every prompt that writes work-log lines ends with the language by name. A line that still comes in another language is
  left out (`harnessLine`), because the fixed lines already say what happens.
  Web addresses and quoted text in a line are not counted, they are in the language of their source.
- Every chat turn carries the answer-language note, which was only on turns with a link or an older chat.
- For a message that shows no language ("ok", an emoji), code reads the user's earlier messages and names the language
  in the note. The live test of 2026-12-23 showed that smaller models do not work it out: "ok" after Arabic was
  answered in English, and an emoji, which had no note at all, was answered in English on a Spanish page.
- A question can be too short to show its language ("best phones this year?"). Then the answer it got tells it, because an
  answer follows its message; not when the message asked for another language. On 50 live chats this cut the unknown cases
  from 11 to 1 (2026-12-23).
- A bare name, number or universal word ("BTC", "iphone 18") has its own note that starts with the language to use. In the
  general note that sentence came last, and "BTC" after a Spanish question was answered in English.
- A short message whose language code can read has it named in the note ("these words are Spanish"). Without it a Spanish
  follow-up in a Portuguese chat was answered in Portuguese and "ok and hbo max?" in German. Text that may be quoted is
  not named, because the request around it can be in another language.
- That note also ends with the language, because German price pages still turned the answer to "ok and hbo max?" German
  (2026-12-24). The longer system rule was tried there first and overflowed an 8,192-token window.
- Only a single bare tag counts ("ar"). A browser sends its own list ("en-US,en;q=0.9") when a page does not set the
  header, for example a page opened before this version, and that is not the app's language.
- A client that names no language (an API caller, the editor extension) gets the message's language in the work log.

## Options not taken

- **The work log in the message's language.** The fixed lines come from the page's dictionary, and only one of the 13 is
  loaded, so an Arabic message on an English page would still mix two languages.
- **A new request field.** Every send of every surface would need it. The header is standard, needs no CORS change and is
  set in one place.
- **Asking the model again when a line is wrong.** It costs a call and seconds on every such turn, for one line.

## Consequences

- Changing the rule means changing one function, `harnessLanguageOf`.
- A dropped line makes the panel shorter. `harness: ... its line is left out` in the log counts how often that happens.

## Trade-off

- **Risk if wrong:** a line or an answer in the wrong language, seen by the user at once. No data is touched.
- **Rollback:** revert the commit and deploy. Nothing is stored that an older version cannot read (`metadata.appLanguage` is
  an extra field).
- **Cost:** about 150 more prompt tokens on turns that had no language note, counted in
  the user's usage like the rest of the prompt, and no extra model call.
- **Dissent:** a reader who writes Arabic on an English page may want Arabic lines too. They get them by choosing Arabic in
  the app, which also words the fixed lines.
