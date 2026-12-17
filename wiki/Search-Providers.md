# Search Providers

Research search sources are data, not code. Each source is a `SearchProvider` row; a `SearchProviderTemplate` row holds a vendor's
ready-made settings (web, news, video, and other vendors).

- Administrators create a row from a template, give a name and a key, and press Test.
- One vendor key fills every row of that vendor in one step; Duplicate copies a row and its key on the server.
- Archive frees the name and keeps run history. A vendor that is out of credit is skipped until an administrator clears it.
- A key is write-only: it is never shown, logged or audited.
- Chat users only see a short list (id, name, kind) of askable sources; the full list is for administrators only.

Details: [service guide](../docs/04-backend/service-guide-research.md), skill `add-a-search-provider-from-a-template.md`.

## The providers screen

- The table shows, per row: key stored or needs a key, on or off (one click), out of credit, chat or Deep research only, and cost per call.
- A vendor bar filters the rows by vendor and shows, per vendor, how many rows hold a key, with a button to set it.
- Edit has an engine choice (when the template has engines) and the reply mapping under Advanced; the server checks the mapping and a refusal shows one clear sentence.
- Duplicate asks which engine the copy uses. Test runs one fixed search and shows the first three results.
- Templates can be edited or switched off by an administrator (audited). A template that is off is not offered when adding a provider; rows already made from it keep working, and the seed never overwrites an edited template.
