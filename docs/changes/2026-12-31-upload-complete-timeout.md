# 2026-12-31 - The upload complete route reads as long as its client waits

`/api/v1/files/upload/chunked/:id/complete` scans the whole file and could outlast the 150 s edge read timeout,
leaving a stored file nobody holds the id of. It now has its own location: 210 s on the single-host edge, 300 s on
the distributed edge (unchanged value). This narrows the window and does not close it.

No migration or setting. nginx is recreated by the deploy.
