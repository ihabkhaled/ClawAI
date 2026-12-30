# Delivery: send a produced file to yourself

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

Lives here because workspace-service holds the user's Drive tokens and the outbound scan gate.

- `POST /api/v1/workspace/deliveries` `{fileId, channel: EMAIL|DRIVE, connectorId?, language?}` sends nothing;
  it answers what would go where, with a `deliveryId` (Redis, `delivery.confirm_ttl_seconds`).
- With `requestId` (the chat message that asked) the file goes out ONCE for that message, from any tab and after any reload:
  confirm first claims the row in `file_delivery_receipts` (unique user + request). Already `SENT` -> the first result again,
  nothing leaves. `SENDING` or `UNCERTAIN` -> `DELIVERY_UNCERTAIN`; an uncertain one goes again only by a prepare made after
  it. A plain failure deletes the row. `GET .../requests/:requestId` -> `{state, destination, url}` is what the card shows
  after a reload. The row holds no address, file name or content, and goes with the account.
- `POST .../:id/confirm` `{confirm: true}` sends once (atomic take). `DELETE .../:id` drops it.
  Chat must never call confirm itself: only a user's click or yes does.
- Recipient is the signed-in user's own email or own writable Drive connection. No recipient field exists.
- The file is owner-checked at file-service (foreign or expired = 404) and malware-scanned again on the exact
  bytes right before it leaves; scanner down = refused. 15 MB ceiling.
- Per-user hourly and daily limits (attempts count); every confirmed attempt publishes `audit.event`
  (no address, no name).
- Confirm reads, scans and sends in one request. Both edge files give `deliveries/:id/confirm` a 1200 s read timeout,
  above every step at its highest setting; a 504 there would make the user send twice.
- A mail or Drive timeout, or an unreadable OK answer, is `DELIVERY_UNCERTAIN` (504): it may have arrived, so never retry it
  automatically. The request is used up either way.
- **Media platform files** (`provenance.origin` `platform` from file-service, inherited by everything made from one):
  the mail and the Drive description say they are for the user's own use, the Drive copy keeps the origin in
  `appProperties`, the preview answers `platformMedia: true`, the audit record names the origin. With
  `delivery.platform_media_enabled` off they are refused at prepare and again at confirm. An origin that cannot be
  read counts as platform; none recorded is an ordinary file.
- Limits are named to the user in MB (`limit` in the error body).
- Settings: `modules/tunable-settings/settings/delivery.settings.ts` (stored, admin-editable). An admin switch turned off
  also stops a delivery that was already prepared. Copy (13 locales): `delivery-translations.ts`.
