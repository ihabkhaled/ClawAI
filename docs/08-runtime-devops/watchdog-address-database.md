# Watchdog address database

What this is for: it lets the security watchdog say which country and network an attacking address belongs to, without
sending that address to anyone. For the operator who installs and refreshes the files.

Without the files the watchdog still works. The address profile says `databaseAvailable: false`, shows no location, and
still shows everything from our own data. The service never downloads anything and never does a live lookup.

## The API

`GET /api/admin/watchdog/addresses/:ip` (admin only, IPv4 or IPv6). It returns the location from the file, tags, and what
our own database holds about the address: first and last seen, event count, alerts by kind, outcomes, bans and the last
20 events. Reads are capped (counts stop at 10,000).

| Tag                 | Comes from                                                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `cloud-provider`    | the network's organisation name matches a list of hosting companies                                                                          |
| `known-scanner`     | the organisation name matches a list of published research scanners, or the address is in a published scanner range (`research-scanners.ts`) |
| `tor-exit`          | the address is in the Tor exit file                                                                                                          |
| `previously-banned` | we hold a `fail2ban-ban` event for it (within the retention period)                                                                          |

A tag is a hint. It never lowers a severity or hides an alert. The two name lists are in
`apps/claw-security-watchdog/src/ip-intel/ip-intel.constants.ts`.

## The files

| Variable                    | Compose default                | File                                      | Size cap |
| --------------------------- | ------------------------------ | ----------------------------------------- | -------- |
| `WATCHDOG_IP_DATABASE_FILE` | `/ip-data/ip2asn-combined.tsv` | IP ranges with country, network and owner | 128 MB   |
| `WATCHDOG_TOR_EXIT_FILE`    | `/ip-data/tor-exit.txt`        | optional: one Tor exit address per line   | 2 MB     |

Outside compose both are unset.

The range file is plain text (not gzipped), tab or comma separated, no header needed:

```
range_start	range_end	AS_number	country_code	AS_description
192.0.2.0	192.0.2.255	64500	US	EXAMPLE-NET
```

Where to get them. Check each site's licence terms before use.

- Ranges: <https://iptoasn.com/>, file `ip2asn-combined.tsv.gz` (IPv4 and IPv6).
- Tor exits: <https://check.torproject.org/torbulkexitlist>.

## Install

On the host, not in the container:

```bash
sudo install -d -m 755 /var/lib/claw-watchdog-ip
cd /var/lib/claw-watchdog-ip
sudo curl -fsSL -o ip2asn.gz https://iptoasn.com/data/ip2asn-combined.tsv.gz
sudo sh -c 'gunzip -c ip2asn.gz > ip2asn-combined.tsv.new'
sudo chmod 644 ip2asn-combined.tsv.new
sudo mv ip2asn-combined.tsv.new ip2asn-combined.tsv
sudo rm ip2asn.gz
sudo curl -fsSL -o tor-exit.txt.new https://check.torproject.org/torbulkexitlist
sudo chmod 644 tor-exit.txt.new
sudo mv tor-exit.txt.new tor-exit.txt
```

The compose files (dev and prod) already mount that directory read-only at `/ip-data` and point both variables at it:

```yaml
volumes:
  - /var/lib/claw-watchdog-ip:/ip-data:ro
```

It is the directory that is mounted, not a single file. A single-file mount keeps showing the old file after `mv`
replaces it.

## Refresh

Run the install commands again (weekly is enough for ranges, daily for Tor exits). No restart: the service rereads a
file when its modification time or size changes, on the next profile request. Always write to a `.new` file and `mv` it,
so the service never reads half a file.

## When it says the database is not available

The service log has a `watchdog ip-intel:` warning with the path. The usual causes:

- the variable is unset, or the path is not mounted;
- the file is still gzipped, empty or an HTML error page (no usable line);
- the file is not readable by the container user (uid 1001);
- the file is over the size cap, or has more than 2,000,000 lines.

A single bad line is skipped. An address that is in no range, or in a range nobody announces, shows no location.
