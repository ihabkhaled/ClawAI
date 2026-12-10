# Change - css-what 8.1.0 closes Dependabot alerts 178, 179 and 180

## Files

- `package-lock.json`
- `docs/changes/2026-12-10-css-what-alerts.md`

## Before

- The root lockfile held `css-what` 8.0.0, reached through `claw-research-service` -> `linkedom` 0.18.15 ->
  `css-select` 7.0.0.
- Three medium Dependabot alerts were open on it: #178 (GHSA-9j36-46c5-8qff, stack exhaustion when serializing deeply
  nested selectors), #179 (GHSA-2xp8-p559-r942, stack overflow when parsing them) and #180 (GHSA-4x64-245j-54h4, raw
  CSS delimiters re-emitted in selectors). `npm run security:check` failed on them.

## Change

- The `node_modules/css-what` entry of the lockfile moved from 8.0.0 to 8.1.0 (`version`, `resolved`, `integrity`).
- No override and no `package.json` change: `css-select` 7.0.0 already accepts `^8.0.0`.

## Now

- The root lockfile has one copy of `css-what`, 8.1.0. `npm audit --package-lock-only` reports 0 vulnerabilities.
- `linkedom` 0.18.15 with `css-what` 8.1.0 was checked in a scratch install: selector queries, Readability and
  Turndown gave the expected results.
- GitHub closes the three alerts only after this lockfile reaches `main`.
- `apps/claw-coding-agent/package-lock.json` is a separate lockfile and is not changed: it still holds `css-what`
  6.2.2 through the development tool `@vscode/vsce` -> `cheerio`. None of the three alerts names that file.

## Why

- 8.1.0 is the first patched release for all three advisories.
- An in-range lockfile update is the smallest fix; an override would have to be maintained for nothing.
