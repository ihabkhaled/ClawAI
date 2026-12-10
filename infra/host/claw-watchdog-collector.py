#!/usr/bin/env python3
"""ClawAI watchdog host collector.

Runs as root on the production host (claw-watchdog-collector.service) and writes snapshots of what only the host can see
into /var/lib/claw-watchdog-host/, which the claw-security-watchdog container mounts read-only at /host-collector.
The container has no docker, ss, fail2ban-client or journal, so without this its network, host and fail2ban watchers
are blind (reason host-collector-missing).

Contract: .clawai-lab/watchdog-v2/CONTRACT.md, docs/08-runtime-devops/watchdog-host-collector.md.
  docker.json  network.json  fail2ban.json  host.json   atomic (tmp + rename), every file has collectedAt + collectorVersion
  fail2ban-events.jsonl                                  append-only, one ban/unban per line, rotated at 10 MB (one old file)
  auth.log                                               new lines of the host sign-in log, 0640 with the source's group,
                                                         rotated at 10 MB; its mtime is refreshed on every good pass
  collector.json                                         which part failed last cycle (for humans; consumers may ignore it)

Read-only toward everything it observes: it only runs `docker ps/inspect`, `ss`, `fail2ban-client status`, `df`,
`systemctl --failed`, `who`, and reads /proc, /var/log/fail2ban.log, /var/log/auth.log and the apt update notice. Every subprocess runs by absolute path with a fixed environment, and docker gets a verified
root-owned 0700 DOCKER_CONFIG (collector-error.json is written if that check fails). It never bans, unbans,
starts or stops anything. A part that fails is NOT written (the old file ages and the watcher reports it stale, which is
honest) and the reason goes to the journal and collector.json. Standard library only (python3 is on the host).
"""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import ipaddress
import json
import os
import re
import signal
import socket
import stat
import subprocess
import sys
import time
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

COLLECTOR_VERSION = "1.1.0"
DEFAULT_OUT_DIR = "/var/lib/claw-watchdog-host"
DEFAULT_F2B_LOG = "/var/log/fail2ban.log"
DEFAULT_AUTH_LOG = "/var/log/auth.log"
AUTH_COPY_NAME = "auth.log"
AUTH_MIRROR_MAX_BYTES = 10 * 1024 * 1024
AUTH_READ_CHUNK_BYTES = 1024 * 1024
AUTH_MAX_BYTES_PER_PASS = 16 * 1024 * 1024
INTERVAL_SECONDS = 15
EVENTS_MAX_BYTES = 10 * 1024 * 1024
COMMAND_TIMEOUT_SECONDS = 10
MAX_OUTBOUND_ENTRIES = 300
MAX_TRACKED_FAILURES = 20000

STOP = {"requested": False}


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


SAFE_PATH = "/usr/sbin:/usr/bin:/sbin:/bin"
BINARY_DIRS = ("/usr/bin", "/usr/sbin", "/bin", "/sbin")
DOCKER_SOCKET = "unix:///var/run/docker.sock"
DOCKER_CONFIG_STATE: Dict[str, Optional[str]] = {"dir": None}


def resolve_binary(name: str) -> str:
    """Absolute path of a system binary from a fixed list of root-owned directories (never PATH lookup)."""
    for directory in BINARY_DIRS:
        candidate = os.path.join(directory, name)
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    raise RuntimeError("%s not found in %s" % (name, ":".join(BINARY_DIRS)))


def private_dir_problem(mode: int, uid: int, expected_uid: int = 0) -> Optional[str]:
    """Why a directory with this stat is not safe to hand to a root process as config, or None when it is."""
    if not stat.S_ISDIR(mode):
        return "not a real directory"
    if uid != expected_uid:
        return "owned by uid %d, not %d" % (uid, expected_uid)
    if mode & 0o022:
        return "group or other writable (mode %o)" % (mode & 0o777)
    return None


def ensure_docker_config(out_dir: str, expected_uid: int = 0) -> str:
    """Root-owned 0700 DOCKER_CONFIG under the collector dir; refuses (raises) when it is not what we expect."""
    path = os.path.join(out_dir, ".docker")
    os.makedirs(path, mode=0o700, exist_ok=True)
    info = os.lstat(path)  # lstat: a symlink is refused, not followed
    problem = private_dir_problem(info.st_mode, info.st_uid, expected_uid)
    if problem:
        raise RuntimeError("docker config dir %s refused: %s" % (path, problem))
    os.chmod(path, 0o700)
    return path


def run(argv: List[str]) -> str:
    """Runs one read-only command by absolute path with a fixed environment; raises RuntimeError on any failure."""
    program = resolve_binary(argv[0])
    env = {"PATH": SAFE_PATH, "LC_ALL": "C", "HOME": "/nonexistent"}
    if argv[0] == "docker":
        config = DOCKER_CONFIG_STATE["dir"]
        if config is None:
            raise RuntimeError("docker refused: no verified DOCKER_CONFIG directory")
        env["DOCKER_CONFIG"] = config
        env["DOCKER_HOST"] = DOCKER_SOCKET
    try:
        done = subprocess.run(
            [program] + argv[1:], capture_output=True, text=True, timeout=COMMAND_TIMEOUT_SECONDS,
            check=False, env=env, cwd="/",
        )
    except subprocess.TimeoutExpired as error:
        raise RuntimeError("%s timed out" % " ".join(argv[:2])) from error
    if done.returncode != 0:
        raise RuntimeError("%s exited %d: %s" % (" ".join(argv[:2]), done.returncode, done.stderr.strip()[:200]))
    return done.stdout


def write_json_atomic(out_dir: str, name: str, payload: Dict[str, Any]) -> None:
    body = dict(payload)
    body["collectedAt"] = now_iso()
    body["collectorVersion"] = COLLECTOR_VERSION
    final = os.path.join(out_dir, name)
    tmp = os.path.join(out_dir, ".%s.tmp" % name)
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(body, handle, separators=(",", ":"))
        handle.flush()
        os.fsync(handle.fileno())
    os.chmod(tmp, 0o644)
    os.replace(tmp, final)


# --------------------------------------------------------------------------- network


def split_address_port(value: str) -> Optional[Tuple[str, int]]:
    """`0.0.0.0:80`, `[::]:443`, `*:22`, `127.0.0.53%lo:53` -> (address, port)."""
    head, sep, tail = value.rpartition(":")
    if not sep or not tail.isdigit():
        return None
    address = head.strip("[]").split("%")[0] or "*"
    return address, int(tail)


def parse_ss_listening(text: str) -> List[Dict[str, Any]]:
    """Parses `ss -H -tulnp`: `tcp LISTEN 0 4096 0.0.0.0:80 0.0.0.0:* users:(("nginx",pid=1,fd=6))`."""
    sockets: List[Dict[str, Any]] = []
    seen = set()
    for line in text.splitlines():
        cols = line.split()
        if len(cols) < 6 or (cols[0], cols[1]) not in (("tcp", "LISTEN"), ("udp", "UNCONN")):
            continue
        parsed = split_address_port(cols[4])
        if parsed is None:
            continue
        match = re.search(r'\(\("([^"]+)"', " ".join(cols[6:]))
        key = (cols[0], parsed[0], parsed[1])
        if key in seen:
            continue
        seen.add(key)
        sockets.append({
            "proto": cols[0], "localAddress": parsed[0], "port": parsed[1],
            "process": match.group(1) if match else None,
        })
    return sockets


def is_external(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global


def parse_ss_established(text: str, listening_ports: Iterable[int]) -> Tuple[int, List[Dict[str, Any]]]:
    """`ss -H -tnp state established`: count, plus host-initiated connections to a public address."""
    ports = set(listening_ports)
    count = 0
    outbound: List[Dict[str, Any]] = []
    for line in text.splitlines():
        cols = line.split()
        if len(cols) < 4:
            continue
        # With `state established` ss drops the State column: Recv-Q Send-Q Local Peer [Process].
        local = split_address_port(cols[2])
        peer = split_address_port(cols[3])
        if local is None or peer is None:
            continue
        count += 1
        if local[1] in ports or not is_external(peer[0]):
            continue
        match = re.search(r'\(\("([^"]+)"', " ".join(cols[4:]))
        outbound.append({"remoteAddress": peer[0], "remotePort": peer[1], "process": match.group(1) if match else None})
    return count, outbound


def hex_to_ip(hex_address: str) -> Optional[str]:
    try:
        raw = bytes.fromhex(hex_address)
    except ValueError:
        return None
    if len(raw) == 4:
        return socket.inet_ntop(socket.AF_INET, raw[::-1])
    if len(raw) == 16:
        words = b"".join(raw[i:i + 4][::-1] for i in range(0, 16, 4))
        ip = ipaddress.IPv6Address(words)
        return str(ip.ipv4_mapped) if ip.ipv4_mapped is not None else str(ip)
    return None


def parse_proc_net_tcp(text: str) -> Tuple[List[Tuple[str, int]], List[Tuple[str, int, int]]]:
    """/proc/<pid>/net/tcp[6] -> (listening [(addr, port)], established [(peer, peerPort, localPort)])."""
    listening: List[Tuple[str, int]] = []
    established: List[Tuple[str, int, int]] = []
    for line in text.splitlines()[1:]:
        cols = line.split()
        if len(cols) < 4:
            continue
        try:
            local_hex, local_port = cols[1].split(":")
            peer_hex, peer_port = cols[2].split(":")
            state = cols[3]
            local_port_n, peer_port_n = int(local_port, 16), int(peer_port, 16)
        except ValueError:
            continue
        local_ip, peer_ip = hex_to_ip(local_hex), hex_to_ip(peer_hex)
        if local_ip is None or peer_ip is None:
            continue
        if state == "0A":
            listening.append((local_ip, local_port_n))
        elif state == "01":
            established.append((peer_ip, peer_port_n, local_port_n))
    return listening, established


def container_outbound(name: str, pid: int, proc_root: str = "/proc") -> List[Dict[str, Any]]:
    """Read-only: the container's connections come from its network namespace file, no exec into it."""
    listening_ports = set()
    established: List[Tuple[str, int, int]] = []
    for table in ("tcp", "tcp6"):
        try:
            with open("%s/%d/net/%s" % (proc_root, pid, table), encoding="utf-8") as handle:
                listening, conns = parse_proc_net_tcp(handle.read())
        except OSError:
            continue
        listening_ports.update(port for _, port in listening)
        established.extend(conns)
    result = []
    seen = set()
    for peer, peer_port, local_port in established:
        if local_port in listening_ports or not is_external(peer):
            continue
        key = (peer, peer_port)
        if key in seen:
            continue
        seen.add(key)
        result.append({"remoteAddress": peer, "remotePort": peer_port, "process": name, "container": name})
    return result


def collect_network(containers: List[Dict[str, Any]]) -> Dict[str, Any]:
    listening = parse_ss_listening(run(["ss", "-H", "-tulnp"]))
    count, outbound = parse_ss_established(run(["ss", "-H", "-tnp", "state", "established"]),
                                           [s["port"] for s in listening if s["proto"] == "tcp"])
    for container in containers:
        pid = container.get("_pid") or 0
        if container.get("state") == "running" and pid > 0:
            outbound.extend(container_outbound(container["name"], pid))
    return {"listening": listening, "establishedCount": count, "outbound": outbound[:MAX_OUTBOUND_ENTRIES]}


# --------------------------------------------------------------------------- docker


def docker_ports(settings: Dict[str, Any]) -> List[str]:
    ports: List[str] = []
    for container_port, bindings in sorted(((settings or {}).get("Ports") or {}).items()):
        if not bindings:
            continue
        for binding in bindings:
            ports.append("%s:%s->%s" % (binding.get("HostIp", ""), binding.get("HostPort", ""), container_port))
    return ports


def shape_container(info: Dict[str, Any], status_text: str) -> Dict[str, Any]:
    state = info.get("State") or {}
    config = info.get("Config") or {}
    host = info.get("HostConfig") or {}
    health = state.get("Health") or {}
    return {
        "id": str(info.get("Id", ""))[:12],
        "name": str(info.get("Name", "")).lstrip("/"),
        "image": config.get("Image", ""),
        "state": state.get("Status", ""),
        "status": status_text,
        "health": health.get("Status"),
        "restartCount": info.get("RestartCount", 0),
        "oomKilled": bool(state.get("OOMKilled", False)),
        "exitCode": state.get("ExitCode", 0),
        "startedAt": state.get("StartedAt", ""),
        "privileged": bool(host.get("Privileged", False)),
        "networkMode": host.get("NetworkMode", ""),
        "user": config.get("User", "") or "",
        "ports": docker_ports(info.get("NetworkSettings") or {}),
        "mounts": [
            {"source": m.get("Source", ""), "destination": m.get("Destination", ""), "rw": bool(m.get("RW", False))}
            for m in (info.get("Mounts") or [])
        ],
        "_pid": state.get("Pid", 0),
    }


def collect_docker() -> List[Dict[str, Any]]:
    ids = run(["docker", "ps", "-aq", "--no-trunc"]).split()
    if not ids:
        return []
    statuses: Dict[str, str] = {}
    for line in run(["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}}\t{{.Status}}"]).splitlines():
        cid, _, text = line.partition("\t")
        statuses[cid] = text
    infos = json.loads(run(["docker", "inspect"] + ids))
    return [shape_container(info, statuses.get(info.get("Id", ""), "")) for info in infos]


def public_containers(containers: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [{k: v for k, v in c.items() if not k.startswith("_")} for c in containers]


# --------------------------------------------------------------------------- fail2ban


def parse_jail_list(text: str) -> List[str]:
    for line in text.splitlines():
        if "Jail list:" in line:
            return [j.strip() for j in line.split("Jail list:", 1)[1].split(",") if j.strip()]
    return []


def parse_jail_status(name: str, text: str) -> Dict[str, Any]:
    def number(label: str) -> int:
        for line in text.splitlines():
            if label in line:
                tail = line.split(label, 1)[1].strip()
                return int(tail) if tail.isdigit() else 0
        return 0

    banned: List[str] = []
    for line in text.splitlines():
        if "Banned IP list:" in line:
            banned = line.split("Banned IP list:", 1)[1].split()
    return {
        "name": name,
        "currentlyFailed": number("Currently failed:"),
        "totalFailed": number("Total failed:"),
        "currentlyBanned": number("Currently banned:"),
        "totalBanned": number("Total banned:"),
        "bannedIPs": banned,
    }


def collect_fail2ban() -> Dict[str, Any]:
    jails = parse_jail_list(run(["fail2ban-client", "status"]))
    if not jails:
        raise RuntimeError("fail2ban-client status lists no jails")
    return {"jails": [parse_jail_status(j, run(["fail2ban-client", "status", j])) for j in jails]}


# --------------------------------------------------------------------------- host


def parse_df(text: str) -> List[Dict[str, Any]]:
    disks = []
    for line in text.splitlines()[1:]:
        cols = line.split()
        if len(cols) < 6 or not cols[4].endswith("%") or not cols[4][:-1].isdigit():
            continue
        mount = " ".join(cols[5:])
        if mount.startswith(("/var/lib/docker/", "/run/", "/snap/", "/sys/", "/proc/", "/dev/")):
            continue
        disks.append({"mount": mount, "usedPercent": int(cols[4][:-1])})
    return disks


def parse_meminfo(text: str) -> Dict[str, Any]:
    values: Dict[str, int] = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[1].isdigit():
            values[parts[0].rstrip(":")] = int(parts[1])
    total = values.get("MemTotal", 0)
    available = values.get("MemAvailable", 0)
    return {"usedPercent": round(100.0 * (total - available) / total, 1) if total else 0}


def parse_who(text: str) -> List[Dict[str, Any]]:
    users = []
    for line in text.splitlines():
        cols = line.split()
        if not cols:
            continue
        match = re.search(r"\(([^)]*)\)\s*$", line)
        users.append({"user": cols[0], "from": match.group(1) if match else ""})
    return users


def parse_security_updates(text: str) -> Optional[int]:
    match = re.search(r"(\d+)\s+(?:of these updates are|updates? (?:is|are)) security", text)
    return int(match.group(1)) if match else None


def read_text(path: str) -> str:
    with open(path, encoding="utf-8", errors="replace") as handle:
        return handle.read()


def collect_host() -> Dict[str, Any]:
    load = [float(x) for x in read_text("/proc/loadavg").split()[:3]]
    failed: List[str] = []
    try:
        failed = [line.split()[0] for line in run(["systemctl", "--failed", "--no-legend", "--plain", "--no-pager"]).splitlines() if line.split()]
    except RuntimeError as error:
        sys.stderr.write("host: systemctl --failed unavailable: %s\n" % error)
    try:
        users = parse_who(run(["who"]))
    except RuntimeError:
        users = []
    security = None
    try:
        security = parse_security_updates(read_text("/var/lib/update-notifier/updates-available"))
    except OSError:
        pass
    return {
        "disk": parse_df(run(["df", "-P", "-x", "tmpfs", "-x", "devtmpfs", "-x", "overlay", "-x", "squashfs"])),
        "memory": parse_meminfo(read_text("/proc/meminfo")),
        "load": load,
        "cpuCount": os.cpu_count() or 1,
        "failedUnits": failed,
        "rebootRequired": os.path.exists("/var/run/reboot-required"),
        "securityUpdates": security,
        "uptimeSeconds": int(float(read_text("/proc/uptime").split()[0])),
        "loggedInUsers": users,
    }


# --------------------------------------------------------------------------- fail2ban events

LOG_LINE = re.compile(
    r"^(?P<date>\d{4}-\d{2}-\d{2})[ T](?P<time>\d{2}:\d{2}:\d{2})(?:[,.](?P<frac>\d+))?(?P<z>Z)?"
    r"\s+fail2ban\.\S+\s*\[\d+\]:\s+\w+\s+\[(?P<jail>[A-Za-z0-9_.-]+)\]\s+"
    r"(?P<verb>Restore Ban|Ban|Unban|Found)\s+(?P<ip>[0-9A-Fa-f:.]+)(?:\s|$)"
)
VERB_ACTION = {"Ban": "ban", "Unban": "unban", "Restore Ban": "restore", "Found": "found"}


def line_timestamp(match: "re.Match[str]") -> str:
    naive = dt.datetime.strptime(match.group("date") + " " + match.group("time"), "%Y-%m-%d %H:%M:%S")
    if match.group("z"):
        aware = naive.replace(tzinfo=dt.timezone.utc)
    else:
        aware = naive.astimezone()  # fail2ban logs in the host's local time
    millis = (match.group("frac") or "0")[:3].ljust(3, "0")
    return aware.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + millis + "Z"


class EventTail:
    """Turns new /var/log/fail2ban.log lines into ban/unban/restore events. `found` lines only feed `failures`."""

    def __init__(self, log_path: str, state_path: str) -> None:
        self.log_path = log_path
        self.state_path = state_path
        self.failures: "collections.OrderedDict[Tuple[str, str], int]" = collections.OrderedDict()
        self.inode: Optional[int] = None
        self.offset = 0
        self.loaded = False

    def load_state(self) -> None:
        self.loaded = True
        try:
            state = json.loads(read_text(self.state_path))
            self.inode, self.offset = int(state["inode"]), int(state["offset"])
        except (OSError, ValueError, KeyError, TypeError):
            self.inode = None  # first run: start at the END of the log, no backfill

    def save_state(self) -> None:
        tmp = self.state_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump({"inode": self.inode, "offset": self.offset}, handle)
        os.replace(tmp, self.state_path)

    def _count_found(self, jail: str, ip: str) -> None:
        key = (jail, ip)
        self.failures[key] = self.failures.pop(key, 0) + 1
        while len(self.failures) > MAX_TRACKED_FAILURES:
            self.failures.popitem(last=False)

    def _parse(self, lines: Iterable[str]) -> List[Dict[str, Any]]:
        events: List[Dict[str, Any]] = []
        for line in lines:
            match = LOG_LINE.match(line)
            if not match:
                continue
            try:
                ip = str(ipaddress.ip_address(match.group("ip")))
            except ValueError:
                continue
            jail, action = match.group("jail"), VERB_ACTION[match.group("verb")]
            if action == "found":
                self._count_found(jail, ip)
                continue
            event: Dict[str, Any] = {"ts": line_timestamp(match), "jail": jail, "action": action, "ip": ip}
            if action == "ban":
                event["failures"] = self.failures.pop((jail, ip), 0)
            events.append(event)
        return events

    @staticmethod
    def _read_complete_lines(path: str, offset: int) -> Tuple[List[str], int]:
        with open(path, "rb") as handle:
            handle.seek(offset)
            chunk = handle.read()
        end = chunk.rfind(b"\n")
        if end < 0:
            return [], offset
        return chunk[: end + 1].decode("utf-8", errors="replace").splitlines(), offset + end + 1

    def poll(self) -> List[Dict[str, Any]]:
        if not self.loaded:
            self.load_state()
        try:
            info = os.stat(self.log_path)
        except OSError:
            return []
        events: List[Dict[str, Any]] = []
        if self.inode is None:
            self.inode, self.offset = info.st_ino, info.st_size
        elif info.st_ino != self.inode:
            # Rotated: finish the old file (now .1) first, then read the new one from its start.
            rotated = self.log_path + ".1"
            try:
                if os.stat(rotated).st_ino == self.inode:
                    lines, _ = self._read_complete_lines(rotated, self.offset)
                    events.extend(self._parse(lines))
            except OSError:
                pass
            self.inode, self.offset = info.st_ino, 0
        elif info.st_size < self.offset:
            self.offset = 0  # truncated in place
        if info.st_size > self.offset:
            lines, self.offset = self._read_complete_lines(self.log_path, self.offset)
            events.extend(self._parse(lines))
        self.save_state()
        return events


def append_events(path: str, events: List[Dict[str, Any]]) -> None:
    if not events:
        return
    try:
        if os.stat(path).st_size > EVENTS_MAX_BYTES:
            os.replace(path, path + ".1")
    except OSError:
        pass
    data = "".join(json.dumps(e, separators=(",", ":")) + "\n" for e in events).encode("utf-8")
    descriptor = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
    try:
        os.write(descriptor, data)
    finally:
        os.close(descriptor)
    os.chmod(path, 0o644)


# --------------------------------------------------------------------------- sign-in log copy


class AuthLogMirror:
    """Copies new lines of the host sign-in log into the collector directory.

    The container used to mount /var/log/auth.log itself. A single-file mount follows the file, not the name, so after
    logrotate the watchdog read the old file for as long as the container lived. It mounts this directory, where every
    new file is visible. Only this one log is copied (never all of /var/log), and the copy has the same readers as the
    source: root and the source's group (adm), mode 0640.

    A pass that cannot read the source raises and leaves the copy's mtime alone; the watchdog calls an old copy stale.
    """

    def __init__(self, source_path: str, copy_path: str, state_path: str) -> None:
        self.source_path = source_path
        self.copy_path = copy_path
        self.state_path = state_path
        self.inode: Optional[int] = None
        self.offset = 0
        self.loaded = False

    def load_state(self) -> None:
        self.loaded = True
        try:
            state = json.loads(read_text(self.state_path))
            self.inode, self.offset = int(state["inode"]), int(state["offset"])
        except (OSError, ValueError, KeyError, TypeError):
            self.inode = None  # first run: start at the END of the log, no backfill

    def save_state(self) -> None:
        tmp = self.state_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump({"inode": self.inode, "offset": self.offset}, handle)
        os.replace(tmp, self.state_path)

    def _open_copy(self, group: int, extra_flags: int = 0) -> int:
        flags = os.O_WRONLY | os.O_APPEND | os.O_CREAT | extra_flags
        flags |= getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
        descriptor = os.open(self.copy_path, flags, 0o640)
        try:
            if hasattr(os, "fchown"):
                try:
                    # Needs no capability: the unit has the group in SupplementaryGroups. Without it the copy stays
                    # root-only and the watchdog says it cannot read it.
                    os.fchown(descriptor, -1, group)
                except PermissionError as error:
                    sys.stderr.write("auth-log: cannot give the copy to group %d: %s\n" % (group, error))
                os.fchmod(descriptor, 0o640)
        except OSError:
            os.close(descriptor)
            raise
        return descriptor

    def _append(self, data: bytes, group: int) -> None:
        try:
            if os.stat(self.copy_path).st_size > AUTH_MIRROR_MAX_BYTES:
                os.replace(self.copy_path, self.copy_path + ".1")
        except FileNotFoundError:
            pass
        descriptor = self._open_copy(group)
        try:
            view = memoryview(data)
            while view:
                view = view[os.write(descriptor, view):]
        finally:
            os.close(descriptor)

    def _copy_from(self, path: str, group: int) -> None:
        """Appends what is new in `path`, whole lines only, at most AUTH_MAX_BYTES_PER_PASS."""
        copied = 0
        with open(path, "rb") as source:
            while copied < AUTH_MAX_BYTES_PER_PASS:
                source.seek(self.offset)
                chunk = source.read(AUTH_READ_CHUNK_BYTES)
                end = chunk.rfind(b"\n")
                if end >= 0:
                    data = chunk[: end + 1]
                elif len(chunk) == AUTH_READ_CHUNK_BYTES:
                    data = chunk  # one line longer than a whole read: pass it on in pieces, never stall
                else:
                    return  # nothing new, or a last line still being written
                self._append(data, group)
                self.offset += len(data)
                copied += len(data)

    def _mark_fresh(self, group: int) -> None:
        os.close(self._open_copy(group))
        os.utime(self.copy_path)

    def poll(self) -> None:
        if not self.loaded:
            self.load_state()
        info = os.stat(self.source_path)
        if self.inode is None:
            self.inode, self.offset = info.st_ino, info.st_size
        elif info.st_ino != self.inode:
            # Rotated: finish the old file (now .1) first, then read the new one from its start.
            rotated = self.source_path + ".1"
            try:
                if os.stat(rotated).st_ino == self.inode:
                    self._copy_from(rotated, info.st_gid)
            except FileNotFoundError:
                pass
            if info.st_size == 0:
                # The syslog daemon may still be writing to the old file: stay on it until the new one has a line.
                self._mark_fresh(info.st_gid)
                self.save_state()
                return
            self.inode, self.offset = info.st_ino, 0
        elif info.st_size < self.offset:
            # Emptied in place. Empty the copy too and write nothing this pass, so the watchdog sees it shrink and its
            # tamper check fires; the new content follows on the next pass.
            os.close(self._open_copy(info.st_gid, os.O_TRUNC))
            self.offset = 0
            self.save_state()
            return
        self._copy_from(self.source_path, info.st_gid)
        self._mark_fresh(info.st_gid)
        self.save_state()


# --------------------------------------------------------------------------- cycle


def run_cycle(out_dir: str, tail: EventTail, auth: Optional[AuthLogMirror] = None) -> Dict[str, str]:
    """One collection pass. Returns {part: error} for every part that failed (those files are left to age)."""
    errors: Dict[str, str] = {}

    def part(name: str, action: Callable[[], None]) -> None:
        try:
            action()
        except Exception as error:  # a part must never stop the others
            errors[name] = str(error)[:300]
            sys.stderr.write("collector: %s failed: %s\n" % (name, error))

    containers: List[Dict[str, Any]] = []

    def docker_part() -> None:
        nonlocal containers
        marker = os.path.join(out_dir, "collector-error.json")
        try:
            DOCKER_CONFIG_STATE["dir"] = ensure_docker_config(out_dir)
        except (RuntimeError, OSError) as error:
            DOCKER_CONFIG_STATE["dir"] = None
            write_json_atomic(out_dir, "collector-error.json", {"error": str(error)[:300]})
            raise RuntimeError(str(error))
        if os.path.exists(marker):
            os.remove(marker)
        containers = collect_docker()
        write_json_atomic(out_dir, "docker.json", {"containers": public_containers(containers)})

    # First: it is the quickest part, and a hung docker command must not hold sign-ins back.
    if auth is not None:
        part("auth-log", auth.poll)
    part("docker", docker_part)
    part("network", lambda: write_json_atomic(out_dir, "network.json", collect_network(containers)))
    part("fail2ban", lambda: write_json_atomic(out_dir, "fail2ban.json", collect_fail2ban()))
    part("host", lambda: write_json_atomic(out_dir, "host.json", collect_host()))
    part("fail2ban-events", lambda: append_events(os.path.join(out_dir, "fail2ban-events.jsonl"), tail.poll()))
    write_json_atomic(out_dir, "collector.json", {"errors": errors})
    return errors


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="ClawAI watchdog host collector (read-only toward the host)")
    parser.add_argument("--out-dir", default=os.environ.get("CLAW_WATCHDOG_HOST_DIR", DEFAULT_OUT_DIR))
    parser.add_argument("--fail2ban-log", default=DEFAULT_F2B_LOG)
    parser.add_argument("--auth-log", default=DEFAULT_AUTH_LOG)
    parser.add_argument("--interval", type=int, default=INTERVAL_SECONDS)
    parser.add_argument("--once", action="store_true", help="collect one snapshot and exit (install check)")
    args = parser.parse_args(argv)

    os.makedirs(args.out_dir, mode=0o755, exist_ok=True)
    os.chmod(args.out_dir, 0o755)
    tail = EventTail(args.fail2ban_log, os.path.join(args.out_dir, ".collector-state.json"))
    auth = AuthLogMirror(args.auth_log, os.path.join(args.out_dir, AUTH_COPY_NAME),
                         os.path.join(args.out_dir, ".auth-state.json"))
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: STOP.update(requested=True))

    while not STOP["requested"]:
        started = time.monotonic()
        errors = run_cycle(args.out_dir, tail, auth)
        if args.once:
            sys.stdout.write("collector: wrote %s (failed parts: %s)\n" % (args.out_dir, ", ".join(errors) or "none"))
            return 1 if errors else 0
        deadline = started + max(1, args.interval)
        while not STOP["requested"] and time.monotonic() < deadline:
            time.sleep(0.5)
    return 0


if __name__ == "__main__":
    sys.exit(main())
