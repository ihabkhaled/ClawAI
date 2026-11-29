# Platform services: hostile text no longer stalls them, and admins can set the audio input price

## What changed for you

- **A very long or hostile text can no longer freeze a service for seconds.** A chat message with a model named in it, a model
  reply, a model's name, a fetched Ollama or Hugging Face page and a configured base URL used to be read by patterns that retry
  the same stretch from every position. On 200,000 characters of one repeated symbol they kept the service busy for 4 to 20
  seconds (a Hugging Face tag of 8,000 digits for 58 seconds). The same text is now read in one pass in well under a second.
  Answers for normal text are unchanged.
- **Admins can set the audio input price.** On the Model Prices page (`/admin/smart-router/model-costs`) the table has a new
  "Audio input" column and the edit dialog a new "Audio input rate" field. A model with no separate audio price shows "No rate"
  (audio is billed at the input price), never `$0.00`. The field is sent with every publish, so editing the text prices of a model
  such as Gemini 2.5 Flash-Lite no longer wipes the audio price the seed or a provider sync set.

- **The llama.cpp binary can be installed again.** The archive step of the llama.cpp service used `require` inside an ES module, so
  every binary install failed with "require is not defined" and local frontier models could never start. It now loads its two
  libraries with `import()`; on the dev stack the binary installed and `llama-server --version` answers `version: 9095`.

## Where

- Routing: the named-model directive removal, catalog id decorations, JSON found in model replies (planner, intent analyzer,
  Ollama router), base URLs, file-intent word edges and parameter sizes. The model price catalogue now returns the audio rate.
- Ollama: the library search page scan, tag sizes, slug hyphenation, base URL.
- llama.cpp: the Hugging Face size guess shared by the two import paths, and the archive extraction (`archive.utility.ts`).
- Connector, image and payment: base-URL trims (chat path, Gemini base, audio and video wire, image edit, xAI image, checkout
  return URLs, Paymob callbacks). The payment checkout service also had a method one line over the lint budget; it was split.
- Frontend: the Model Prices page only. The health service had no affected spots.
- Notes: each service's `CLAUDE.md` and guide, `docs/05-frontend/admin-model-billing-and-exposure.md`, QA record
  `docs/qa-evidence/2026-11-29-platform-linear-text.md`.

## Proof

Each replaced pattern has a test that runs the old pattern and the new code on thousands of small generated texts and requires
the same result (for the Ollama page scan, on 833 pages recorded from the old pattern), plus a test that gives 200,000 hostile
characters and requires an answer within 500 ms. On the local stack a 99,000-comma message that names a model was answered in
37 ms (the old tidy chain took 3.7 s on the same text), and the Model Prices page was driven in a headless browser.

## Needs a follow-up

- The three new labels need translations in all 13 languages (`adminModelCosts.table.audioInputRate`,
  `adminModelCosts.form.audioInputRate`, `adminModelCosts.form.audioInputHelp`); until they are added the page shows the key.
- An admin publish still clears the rates the page does not carry (cache write, reasoning, per-unit rates), because a publish
  builds a whole new version from what it is sent.
