# ADR-236: A blocked Thread draft can be fixed by hiding the flagged values, or by consenting to publish some

- Status: Accepted (2026-11-29)
- Owner request: an incident article carries a public bank account number; the sensitive-details scan blocked it and
  the only way out was to edit the text by hand. "Ask explicitly if they accept, then publish and consent, or modify
  it automatically without changing the topic and auto approve."

## Decision

1. **Hide.** The service masks only the flagged characters (numbers keep the last four, an IBAN its country code;
   e-mail addresses and secrets are removed entirely) and changes nothing else.
2. **Consent.** The author may keep only IBANs, e-mail addresses and account numbers, after an explicit
   confirmation (`acknowledged: true`). A secret or key, a national ID number, or a payment card number can never be
   consented to. A checksum number counts as a card when its prefix and length match a payment network; any other
   checksum number is an account number.
3. **Only hashes are stored.** `thread_publications.safety_consents` keeps the kind, a SHA-256 of the normalised
   value (spacing, dashes, case and digit script ignored) and the time. Later edits that keep the same value pass.
4. **Approval.** The fix creates a new revision; the blocked one is unchanged. A draft that had already passed the
   Judge and Critic is approved at once with its scores, at no cost (only the flagged characters differ). A draft
   never reviewed goes through the ordinary paid review. Publishing stays the owner's separate action.
5. **A value in a source link** cannot be hidden or consented to (`THREAD_SAFETY_UNRESOLVABLE`).

## Alternatives rejected

- Letting the author consent to anything: would let a card number, ID or key reach a public page.
- A model deciding what is public: not auditable, and a wrong "public" publishes private data.
- Editing the blocked revision in place: revisions are immutable records of what was reviewed.
- Publishing automatically after consent: publishing is public and stays an explicit action.

## Consequences

- Account numbers that happen to use a card network's prefix and length can only be hidden, not kept.
- Addendum 2026-11-29: an IBAN written in groups (spaces, no-break or thin spaces, or hyphens) is now detected with a
  linear scan, checked with the ISO 13616 mod-97 checksum and per-country length, and redacted as one span. Still missed:
  an IBAN hard-wrapped across lines, written with two separators in a row, or with a first group under 4 characters.
- Reversal: remove the consent route; stored hashes then stop mattering and the scan blocks again on the next edit.
