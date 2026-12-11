#!/usr/bin/env python3
"""ClawAI watchdog blocker: applies the security watchdog's 24-hour blocks through fail2ban (ADR-282).

Runs as root on the production host (claw-watchdog-blocker.service). The watchdog container has no root, no docker
socket and no firewall access: it can only write one file, /var/lib/claw-watchdog-blocks/requests.json, listing the
addresses that should be blocked right now. This program treats that file as HOSTILE input, checks every entry again,
and makes the fail2ban jail `claw-watchdog` match it with `fail2ban-client set claw-watchdog banip|unbanip <ip>`.
It can do nothing else: no other jail, no other command, no shell.

Refused no matter what the file says: anything that is not one public address, this server's own addresses, whoever is
connected over ssh right now, fail2ban's ignore list, verified search crawlers, an expiry in the past or more than 24
hours ahead, more than 100 entries, more than 20 new addresses an hour. A file it cannot read changes nothing.

It reports to /var/lib/claw-watchdog-host/blocker.json, which the container mounts read-only.
Standard library only.
"""

from __future__ import annotations

import argparse
import datetime as dt
import ipaddress
import json
import os
import re
import signal
import stat
import subprocess
import sys
import time
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

VERSION = "1.0.0"
JAIL = "claw-watchdog"
DEFAULT_REQUESTS = "/var/lib/claw-watchdog-blocks/requests.json"
DEFAULT_STATUS = "/var/lib/claw-watchdog-host/blocker.json"
CRAWLER_FILES = (
    "/var/lib/claw/verified-crawlers/ranges.conf",
    "/srv/clawai/infra/nginx/verified-crawlers/ranges.conf",
)
INTERVAL_SECONDS = 5
# Must equal the watchdog's own limits (src/response/response.constants.ts); a test compares them.
MAX_ENTRIES = 100
MAX_NEW_BANS_PER_HOUR = 20
BLOCK_SECONDS = 24 * 60 * 60
CLOCK_SLACK_SECONDS = 5 * 60
MAX_REQUEST_BYTES = 256 * 1024
MAX_CRAWLER_BYTES = 4 * 1024 * 1024
COMMAND_TIMEOUT_SECONDS = 20
SAFE_PATH = "/usr/sbin:/usr/bin:/sbin:/bin"
BINARY_DIRS = ("/usr/bin", "/usr/sbin", "/bin", "/sbin")

Runner = Callable[[List[str]], str]
STOP = {"requested": False}


def run(argv: List[str]) -> str:
    """One command by absolute path with a fixed environment; RuntimeError on any failure."""
    program = None
    for directory in BINARY_DIRS:
        candidate = os.path.join(directory, argv[0])
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            program = candidate
            break
    if program is None:
        raise RuntimeError("%s not found" % argv[0])
    try:
        done = subprocess.run(
            [program] + argv[1:], capture_output=True, text=True, timeout=COMMAND_TIMEOUT_SECONDS,
            check=False, env={"PATH": SAFE_PATH, "LC_ALL": "C", "HOME": "/nonexistent"}, cwd="/",
        )
    except subprocess.TimeoutExpired as error:
        raise RuntimeError("%s timed out" % argv[0]) from error
    if done.returncode != 0:
        raise RuntimeError("%s exited %d: %s" % (argv[0], done.returncode, (done.stderr or done.stdout).strip()[:200]))
    return done.stdout


def read_bounded(path: str, limit: int) -> bytes:
    """The content of a regular file, never through a symlink, never more than `limit` bytes."""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    fd = os.open(path, flags)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise ValueError("not a regular file")
        if info.st_size > limit:
            raise ValueError("file too large")
        with os.fdopen(fd, "rb", closefd=False) as handle:
            return handle.read(limit)
    finally:
        os.close(fd)


def parse_public_address(value: Any) -> Optional[str]:
    """The canonical text of one public address, or None. No ranges, no zones, no private or reserved space."""
    if not isinstance(value, str) or len(value) > 45 or not re.fullmatch(r"[0-9A-Fa-f.:]+", value):
        return None
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        return None
    mapped = getattr(address, "ipv4_mapped", None)
    if mapped is not None:
        address = mapped
    if not address.is_global or address.is_multicast or address.is_reserved:
        return None
    return str(address)


def parse_time(value: Any) -> Optional[float]:
    if not isinstance(value, str):
        return None
    try:
        parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed.timestamp() if parsed.tzinfo else None


def parse_requests(raw: bytes) -> List[Dict[str, Any]]:
    """The list of wanted blocks. ValueError when the file is not what the watchdog writes."""
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("blocks"), list):
        raise ValueError("unknown request format")
    return [item for item in data["blocks"] if isinstance(item, dict)]


def parse_networks(text: str) -> List[Any]:
    """Every CIDR or address at the start of a word in `text` (crawler file lines, fail2ban's ignore list)."""
    networks = []
    for token in re.findall(r"(?<![\w.:])[0-9A-Fa-f]*[.:][0-9A-Fa-f.:]*(?:/\d{1,3})?", text):
        try:
            networks.append(ipaddress.ip_network(token.rstrip("."), strict=False))
        except ValueError:
            continue
    return networks


def in_networks(address: str, networks: List[Any]) -> bool:
    parsed = ipaddress.ip_address(address)
    return any(parsed.version == network.version and parsed in network for network in networks)


def crawler_networks(paths: Tuple[str, ...]) -> List[Any]:
    for path in paths:
        try:
            text = read_bounded(path, MAX_CRAWLER_BYTES).decode("utf-8", "replace")
        except (OSError, ValueError):
            continue
        lines = [line.split()[0] for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]
        networks = parse_networks("\n".join(lines))
        if networks:
            return networks
    return []


def parse_banned(status_output: str) -> Set[str]:
    match = re.search(r"Banned IP list:[ \t]*(.*)", status_output)
    banned = set()
    for token in (match.group(1).split() if match else []):
        try:
            banned.add(str(ipaddress.ip_address(token)))
        except ValueError:
            continue
    return banned


def own_addresses(runner: Runner) -> Set[str]:
    output = runner(["ip", "-o", "addr", "show"])
    found = set()
    for token in re.findall(r"\binet6?\s+([0-9A-Fa-f.:]+)", output):
        try:
            found.add(str(ipaddress.ip_address(token)))
        except ValueError:
            continue
    return found


def ssh_peers(runner: Runner) -> Set[str]:
    """Addresses connected to port 22 right now: the operator must never lock themselves out."""
    output = runner(["ss", "-H", "-t", "-n", "state", "established", "( sport = :22 )"])
    peers = set()
    for line in output.splitlines():
        columns = line.split()
        if not columns:
            continue
        host = columns[-1].rpartition(":")[0].strip("[]").split("%")[0]
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            continue
        peers.add(str(getattr(address, "ipv4_mapped", None) or address))
    return peers


def plan(
    requests: List[Dict[str, Any]],
    banned: Set[str],
    now: float,
    protected: Dict[str, Any],
    history: Dict[str, float],
) -> Tuple[List[Tuple[str, float]], List[str], List[Dict[str, str]], Set[str]]:
    """(addresses to ban with their expiry, addresses to unban, refusals, addresses still wanted)."""
    wanted: Dict[str, float] = {}
    refused: List[Dict[str, str]] = []

    def refuse(raw: Any, reason: str) -> None:
        refused.append({"address": str(raw)[:45], "reason": reason})

    for index, item in enumerate(requests):
        raw = item.get("address")
        if index >= MAX_ENTRIES:
            refuse(raw, "too-many-entries")
            continue
        address = parse_public_address(raw)
        expires = parse_time(item.get("expiresAt"))
        if address is None:
            refuse(raw, "not-a-public-address")
        elif expires is None or expires > now + BLOCK_SECONDS + CLOCK_SLACK_SECONDS:
            refuse(address, "bad-expiry")
        elif expires <= now:
            continue
        elif address in protected["own"]:
            refuse(address, "own-address")
        elif address in protected["ssh"]:
            refuse(address, "ssh-session")
        elif in_networks(address, protected["ignored"]):
            refuse(address, "fail2ban-ignored")
        elif in_networks(address, protected["crawlers"]):
            refuse(address, "search-crawler")
        else:
            wanted[address] = expires

    new_this_hour = sum(1 for at in history.values() if now - at < 3600)
    to_ban: List[Tuple[str, float]] = []
    for address, expires in wanted.items():
        if address in banned:
            continue
        if not protected["crawlers"]:
            refuse(address, "crawler-ranges-unavailable")
            continue
        # Putting back a ban fail2ban lost (a restart) is not a new block.
        if address not in history:
            if new_this_hour >= MAX_NEW_BANS_PER_HOUR:
                refuse(address, "hourly-limit")
                continue
            new_this_hour += 1
        to_ban.append((address, expires))
    # Anything in our jail that is no longer wanted (expired, lifted by an admin, now protected) is released.
    to_unban = sorted(banned - set(wanted))
    return to_ban, to_unban, refused, set(wanted)


def load_history(status_path: str, now: float) -> Dict[str, float]:
    """When each address was first banned in the last 24 hours, kept across restarts in the status file."""
    try:
        saved = json.loads(read_bounded(status_path, MAX_REQUEST_BYTES).decode("utf-8")).get("history", {})
        return {
            str(address): float(at)
            for address, at in saved.items()
            if now - float(at) < BLOCK_SECONDS
        }
    except (OSError, ValueError, TypeError, AttributeError):
        return {}


def write_status(path: str, payload: Dict[str, Any]) -> None:
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, separators=(",", ":"))
    os.chmod(temporary, 0o644)
    os.replace(temporary, path)


def run_once(
    runner: Runner,
    requests_path: str,
    status_path: str,
    crawler_paths: Tuple[str, ...],
    history: Dict[str, float],
    now: float,
) -> Dict[str, Any]:
    errors: List[str] = []
    refused: List[Dict[str, str]] = []
    applied: List[str] = []
    own: Set[str] = set()
    jail_available = False
    for address in [address for address, at in history.items() if now - at >= BLOCK_SECONDS]:
        del history[address]
    try:
        banned = parse_banned(runner(["fail2ban-client", "status", JAIL]))
        jail_available = True
        own = own_addresses(runner)
        protected = {
            "own": own,
            "ssh": ssh_peers(runner),
            "ignored": parse_networks(runner(["fail2ban-client", "get", JAIL, "ignoreip"])),
            "crawlers": crawler_networks(crawler_paths),
        }
        try:
            requests = parse_requests(read_bounded(requests_path, MAX_REQUEST_BYTES))
        except FileNotFoundError:
            # The watchdog has not written yet. fail2ban's own 24 h bantime still expires what is banned.
            requests = None
        if requests is not None:
            to_ban, to_unban, refused, wanted = plan(requests, banned, now, protected, history)
            for address in to_unban:
                try:
                    runner(["fail2ban-client", "set", JAIL, "unbanip", address])
                    banned.discard(address)
                    print("unbanned %s" % address, flush=True)
                except RuntimeError as error:
                    errors.append(str(error))
            for address, _expires in to_ban:
                try:
                    runner(["fail2ban-client", "set", JAIL, "banip", address])
                    banned.add(address)
                    history.setdefault(address, now)
                    print("banned %s" % address, flush=True)
                except RuntimeError as error:
                    errors.append(str(error))
            applied = sorted(banned & wanted)
        else:
            applied = sorted(banned)
    except (RuntimeError, OSError, ValueError) as error:
        errors.append(str(error)[:300])
    status = {
        "version": VERSION,
        "collectedAt": dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "jail": JAIL,
        "jailAvailable": jail_available,
        "applied": applied,
        "refused": refused[:MAX_ENTRIES],
        "ownAddresses": sorted(own),
        "errors": errors[:10],
        "history": history,
    }
    write_status(status_path, status)
    return status


def main(argv: List[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--requests", default=DEFAULT_REQUESTS)
    parser.add_argument("--status", default=DEFAULT_STATUS)
    args = parser.parse_args(argv)
    signal.signal(signal.SIGTERM, lambda *_: STOP.update(requested=True))
    history = load_history(args.status, time.time())
    last_errors: List[str] = []
    while not STOP["requested"]:
        status = run_once(run, args.requests, args.status, CRAWLER_FILES, history, time.time())
        if status["errors"] and status["errors"] != last_errors:
            print("error: %s" % "; ".join(status["errors"]), file=sys.stderr, flush=True)
        last_errors = status["errors"]
        if args.once:
            return 1 if status["errors"] else 0
        time.sleep(INTERVAL_SECONDS)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
