# Thread creation can be switched off per role or plan

## What changed for you

- An administrator can now switch off **creating** Threads for a role or a plan. A plan can show it as locked with an
  upgrade offer, or hide it.
- **Nothing you already made is taken away.** You can still open, publish an approved version, unpublish, delete and
  export your Threads, and answer readers' suggestions.
- **Reading and taking part are never switched off**: public Threads, the Board, comments, likes, suggestions and
  reports work for everyone.
- A refused request now says which it is: your role, your plan, your monthly Thread allowance, or "could not be checked,
  try again".

- **How many Threads you get now depends only on your plan's Thread allowance** (a monthly number and, on Free, one for
  the life of the account). Threads no longer use up your research, Judge or Critic allowances in chat, and using
  those in chat no longer costs you a Thread. Nobody's number changed. A plan an administrator made themselves can
  now create Threads.

## Where

- threads-service: `modules/generation-access/` and every generation entry.
- thread-generation-service: the budget client forwards auth-service's refusals.
- Needs the auth-service that sends `featureAccess`; deploy auth-service first.
- The web app does not yet hide the buttons or translate the new codes (follow-up).
