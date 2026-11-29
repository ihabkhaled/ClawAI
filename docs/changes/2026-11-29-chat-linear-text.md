# Chat no longer freezes on odd text, and a timed-out Compare model stops generating

- "Read aloud" on a very long or odd reply (100,000 spaces, newlines, brackets or table bars) used to hold
  the whole chat service for 13 to 23 seconds on one request, so every other chat waited too. It now takes
  4 to 12 milliseconds, and the spoken text is exactly the same.
- The same kind of slowdown is gone from the places that read a model's answer for JSON, a code block or
  quote marks (judge, critic, consensus, verifier, research gate and planner, Runtime V2 tool answers), and
  from the places that tidy a web address (the base address of a provider, the share link, the research
  source list). Each took 11 to 14 seconds on 200,000 odd characters; each now takes under 2 milliseconds.
  Normal answers and addresses give exactly the same result as before.
- Compare: when one model runs out of its time, the app already showed that model as timed out, but the
  model kept generating in the background and the whole answer was still charged. Now the request to the
  provider is closed the moment the lane times out, so the model stops, and only what it had streamed is
  charged. A live run against Gemini with a 9 second limit stopped at 68 characters and sent nothing more;
  the same question with no limit ran 62 seconds and 2,431 characters.
- Open: a Compare lane that uses a plugin or an image/video tool, and a Consensus candidate, still run on
  after their time is up (they use a different call path).
- Research no longer fires on small talk typed in a language the AI barely knows. A thanks, a greeting or a
  joke request in Breton, Guarani, Lingala, Zulu and similar languages used to trigger a web search about 1 time
  in 2 (26 of 55 in a test); now about 1 in 9 (6 of 55). Real lookups (song lyrics, quotes, news, prices) still
  search every time in the same tests (59 of 59 and 64 of 64).
