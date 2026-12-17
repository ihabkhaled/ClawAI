# Search Providers

Research search sources are data, not code. Each source is a `SearchProvider` row; a `SearchProviderTemplate` row holds a vendor's
ready-made settings (web, news, video, and other vendors).

- Administrators create a row from a template, give a name and a key, and press Test.
- One vendor key fills every row of that vendor in one step; Duplicate copies a row and its key on the server.
- Archive frees the name and keeps run history. A vendor that is out of credit is skipped until an administrator clears it.
- A key is write-only: it is never shown, logged or audited.
- Chat users only see a short list (id, name, kind) of askable sources.

Details: [service guide](../docs/04-backend/service-guide-research.md), skill `add-a-search-provider-from-a-template.md`.
