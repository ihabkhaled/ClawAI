# Gemini's December 1 reroute: tool calls and transcription

## What changes on Google's side

From 2026-12-01 Google serves `gemini-2.5-flash` with `gemini-3.5-flash-lite` and
`gemini-2.5-pro` with `gemini-3.8-flash`. The new models behave differently.

## What would have broken

- A chat that used a tool (media, plugins) would fail on the second step: the model's signature
  was not sent back, and Google answers that with an error.
- Two tool calls made at once were merged into one broken call.
- A tool call without its `operation` field was dropped, so the tool never ran.
- A voice note transcribed with 2.5 Flash would fail, because the "no thinking" setting is
  rejected by the new model.

## What changed

All four are fixed. The signature is stored and sent back to Gemini only. Calls are told apart
by their ids. A tool with one operation fills it in. The "no thinking" setting now goes to 2.5
Flash-Lite only.

## How it was checked

Live calls to Google with the local connector, one full chat turn on each model that made a
real audio clip, and new tests for every case.

## Still open (money decisions)

- Google charges audio on 2.5 Flash-Lite at three times its text price; we bill the text price.
- From January 2027 the model behind 2.5 Pro costs more per input token than our price row.
- The two Gemini preview voice models close on 2026-12-18.
