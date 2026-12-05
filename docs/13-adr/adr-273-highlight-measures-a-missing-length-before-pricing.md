# ADR-273: Highlight Studio measures a missing length before pricing, for named sites only

- Status: Accepted (2026-12-05). Built, tested, probed on the local stack from a residential address. Not deployed.
- Amends: [ADR-237](adr-237-highlight-studio.md) (a source with no length was always refused).
- Rules: [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md).

## Context

A live test of the 75 registry platforms (2026-12-05) found sites whose recorded videos yt-dlp reads but for which it
states no length: Instagram, LinkedIn, Bluesky, Dropbox, Picarto and LRT. The probe refused them, because the length
limit and the price both come from it.

## Decision

1. **Only named hosts are measured** (`HIGHLIGHT_MEASURED_DURATION_HOSTS`): bsky.app, picarto.tv, lrt.lt, dropbox.com
   and instagram.com. Every other source with no length stays refused.
2. **Two ways to measure, neither opens media.**
   - HLS sites: the playlist yt-dlp names is read as text and its `#EXTINF` figures are added up. It must be a
     finished media playlist (`#EXT-X-ENDLIST`, no variant list), so a live stream is never measured. At most two
     renditions are tried. The request goes through the run's own egress guard (the same loopback proxy yt-dlp gets,
     chained to `highlight-egress` in the worker): https on 443, TLS verified, at most two redirects each asked of the
     guard again, 8 MiB, 10 seconds. The text is not stored or logged.
   - Instagram: its media links carry `duration_s` in the `efg` parameter. No request is made.
3. **Held to the figure before any charge.** The plan's length limit applies to the measured figure at the probe and at
   PREFLIGHT, and the price is quoted on it. ACQUIRE (download, virus scan, ffprobe) runs before the first charge and,
   for these hosts, refuses a file longer than the figure plus the completeness tolerance
   (`HIGHLIGHT_SOURCE_UNSUPPORTED`). A shorter file was already refused (`HIGHLIGHT_SOURCE_INCOMPLETE`).
4. **LinkedIn stays refused.** It offers only plain MP4 links and states no length anywhere yt-dlp reads. Measuring it
   would mean reading the MP4 header of a file that has not been scanned, in the API container: rule 73 forbids it.
5. **Charging and refunds are unchanged.**

## Consequences

- The figure is the site's own, as a stated length is; the file itself is the final check.
- A Dropbox link with no preview playlist stays refused. A preview shorter than the file is caught at ACQUIRE.
- Instagram's `efg` parameter is undocumented. If it goes away, Instagram links are refused again, never mispriced.

## Rejected

- Reading `moov`/`mvhd` with ranged requests: parses unscanned bytes (rule 73).
- ffprobe on the remote link: an unscanned decoder input, in the container that holds the platform's secrets.
- Quoting the plan's longest video when the length is unknown: changes what the user approves and is charged.
