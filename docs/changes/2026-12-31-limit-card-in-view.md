# 2026-12-31 - The limit card in Compare and the labs is brought into view

- **Before:** a send refused for a plan limit drew the card where it falls on the page. In Compare at 1366x900 that is
  below the visible screen, and in a lab it can be above or below it. It looked as if nothing had happened.
- **After:** when the card appears, its page scrolls just far enough to show it and keyboard focus moves to it. The
  card has a name (its title) for screen readers. The jump is instant, never animated, so it also suits reduced motion.
- **Why:** found in a live check.
- **Follow-up (same day):** on 1.365.0 the card was still cut off at the top in the Consensus, Repair and Escalation
  labs: it was scrolled to while the run's loading block was above it, and that block then left. The labs now scroll
  after the send has ended.
- **Chat:** unchanged. The thread list already follows its bottom edge after a send, and an empty thread draws the card
  at the top of the list (read from the code, not checked in a browser).
- **Switch:** none. Web only.
