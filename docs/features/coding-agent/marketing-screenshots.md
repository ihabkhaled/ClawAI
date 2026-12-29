# Coding Agent marketing screenshots

Used by `/coding-agent` (`CODING_AGENT_SCREENSHOTS`). They are the extension's real webview, served by its test fixture,
with invented sample data. Never use a real account, repository or conversation.

Retake (headless, no window), from `apps/claw-coding-agent`:

```sh
node ../claw-frontend/tools/screenshots/capture-coding-agent.cjs "$(pwd)/../claw-frontend/public/marketing/coding-agent"
```

Retake when the chat panel, the timeline or the bypass badge changes. The pictures show the English panel; the alt text
is translated. No video yet.
