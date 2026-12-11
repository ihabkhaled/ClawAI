"""Tests for claw-watchdog-blocker.py (no root, no fail2ban needed).

Run: python3 -I -m unittest infra/host/test_claw_watchdog_blocker.py   (from the repository root)
"""

import importlib.util
import json
import os
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = importlib.util.spec_from_file_location("blocker", os.path.join(HERE, "claw-watchdog-blocker.py"))
blocker = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(blocker)

NOW = 1_800_000_000.0
IP_ADDR = "1: lo    inet 127.0.0.1/8 scope host lo\n2: eth0    inet 11.0.0.1/24 brd 11.0.0.255 scope global eth0\n"
SSH_PEERS = "0      0      11.0.0.1:22      11.0.0.200:50519\n"
IGNORED = "These IP addresses/networks are ignored:\n|- 127.0.0.0/8\n|- 172.16.0.0/12\n`- 11.9.9.9\n"


def iso(seconds):
    return blocker.dt.datetime.fromtimestamp(seconds, blocker.dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def wanted(address, seconds=3600):
    return {"address": address, "expiresAt": iso(NOW + seconds)}


class FakeHost:
    """Stands in for fail2ban-client, ip and ss."""

    def __init__(self, banned=()):
        self.banned = set(banned)
        self.commands = []
        self.jail_missing = False

    def __call__(self, argv):
        self.commands.append(argv)
        if argv[0] == "ip":
            return IP_ADDR
        if argv[0] == "ss":
            return SSH_PEERS
        if argv[1] == "status":
            if self.jail_missing:
                raise RuntimeError("fail2ban-client exited 255: no such jail")
            return "Status for the jail: claw-watchdog\n   `- Banned IP list:\t%s\n" % " ".join(sorted(self.banned))
        if argv[1] == "get":
            return IGNORED
        if argv[3] == "banip":
            self.banned.add(argv[4])
        else:
            self.banned.discard(argv[4])
        return "1\n"


class BlockerTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.requests = os.path.join(self.dir, "requests.json")
        self.status = os.path.join(self.dir, "blocker.json")
        self.crawlers = os.path.join(self.dir, "ranges.conf")
        with open(self.crawlers, "w", encoding="utf-8") as handle:
            handle.write("# generated\n66.249.64.0/19 google;\n2001:4860:4801::/48 google;\n")
        self.history = {}

    def write(self, blocks):
        with open(self.requests, "w", encoding="utf-8") as handle:
            json.dump({"version": 1, "blocks": blocks}, handle)

    def run_once(self, host, now=NOW):
        return blocker.run_once(host, self.requests, self.status, (self.crawlers,), self.history, now)

    def test_bans_a_wanted_public_address_and_reports_it(self):
        self.write([wanted("11.22.33.44"), wanted("2a00:1450:4001::1")])
        host = FakeHost()
        status = self.run_once(host)
        self.assertEqual(host.banned, {"11.22.33.44", "2a00:1450:4001::1"})
        self.assertEqual(status["applied"], ["11.22.33.44", "2a00:1450:4001::1"])
        self.assertTrue(status["jailAvailable"])
        self.assertEqual(status["errors"], [])
        with open(self.status, encoding="utf-8") as handle:
            self.assertEqual(json.load(handle)["applied"], status["applied"])

    def test_unbans_what_is_no_longer_listed_or_has_expired(self):
        self.write([wanted("11.22.33.44", -5)])
        host = FakeHost(banned={"11.22.33.44", "11.22.33.55"})
        self.run_once(host)
        self.assertEqual(host.banned, set())

    def test_refuses_every_protected_address(self):
        cases = {
            "127.0.0.1": "not-a-public-address",
            "10.1.2.3": "not-a-public-address",
            "172.18.0.5": "not-a-public-address",
            "192.168.1.1": "not-a-public-address",
            "::1": "not-a-public-address",
            "fd00::1": "not-a-public-address",
            "::ffff:10.0.0.1": "not-a-public-address",
            "224.0.0.1": "not-a-public-address",
            "11.0.0.1": "own-address",
            "11.0.0.200": "ssh-session",
            "11.9.9.9": "fail2ban-ignored",
            "66.249.66.1": "search-crawler",
        }
        self.write([wanted(address) for address in cases])
        host = FakeHost()
        status = self.run_once(host)
        self.assertEqual(host.banned, set())
        reasons = [entry["reason"] for entry in status["refused"]]
        self.assertEqual(reasons, list(cases.values()))

    def test_hostile_text_never_reaches_a_command(self):
        self.write([wanted(value) for value in ["11.22.33.44; rm -rf /", "--all", "0.0.0.0/0", "11.0.0.0/8", "fe80::1%eth0"]]
                   + [{"address": 12, "expiresAt": iso(NOW + 60)}])
        host = FakeHost()
        status = self.run_once(host)
        self.assertEqual([c for c in host.commands if c[-2] in ("banip", "unbanip")], [])
        self.assertEqual(len(status["refused"]), 6)

    def test_refuses_an_expiry_longer_than_a_day_or_without_a_time_zone(self):
        self.write([wanted("11.22.33.44", 2 * 86400), {"address": "11.22.33.45", "expiresAt": "2030-01-01T00:00:00"}])
        host = FakeHost()
        status = self.run_once(host)
        self.assertEqual(host.banned, set())
        self.assertEqual([entry["reason"] for entry in status["refused"]], ["bad-expiry", "bad-expiry"])

    def test_limits_new_bans_per_hour_and_entries(self):
        self.write([wanted("11.22.%d.%d" % (index // 200, index % 200 + 1)) for index in range(130)])
        host = FakeHost()
        status = self.run_once(host)
        self.assertEqual(len(host.banned), blocker.MAX_NEW_BANS_PER_HOUR)
        reasons = [entry["reason"] for entry in status["refused"]]
        self.assertIn("hourly-limit", reasons)
        self.run_once(host, NOW + 60)
        self.assertEqual(len(host.banned), blocker.MAX_NEW_BANS_PER_HOUR)

    def test_restoring_a_lost_ban_does_not_count_against_the_hourly_limit(self):
        blocks = [wanted("11.22.0.%d" % index, 7200) for index in range(1, 21)]
        self.write(blocks)
        host = FakeHost()
        self.run_once(host)
        host.banned.clear()
        self.run_once(host, NOW + 5)
        self.assertEqual(len(host.banned), 20)

    def test_a_broken_or_missing_file_changes_nothing(self):
        host = FakeHost(banned={"11.22.33.44"})
        self.run_once(host)
        self.assertEqual(host.banned, {"11.22.33.44"})
        for content in ["not json", '{"version": 2, "blocks": []}', "[]", " " * (blocker.MAX_REQUEST_BYTES + 1)]:
            with open(self.requests, "w", encoding="utf-8") as handle:
                handle.write(content)
            status = self.run_once(host)
            self.assertEqual(host.banned, {"11.22.33.44"})
            self.assertTrue(status["errors"])

    def test_without_crawler_ranges_it_adds_no_ban_but_still_releases(self):
        os.remove(self.crawlers)
        self.write([wanted("11.22.33.44")])
        host = FakeHost(banned={"11.22.33.55"})
        status = self.run_once(host)
        self.assertEqual(host.banned, set())
        self.assertEqual(status["refused"][0]["reason"], "crawler-ranges-unavailable")

    def test_reports_a_missing_jail(self):
        self.write([wanted("11.22.33.44")])
        host = FakeHost()
        host.jail_missing = True
        status = self.run_once(host)
        self.assertFalse(status["jailAvailable"])
        self.assertTrue(status["errors"])
        self.assertEqual(host.banned, set())

    def test_history_survives_a_restart(self):
        self.write([wanted("11.22.33.44")])
        self.run_once(FakeHost())
        self.assertIn("11.22.33.44", blocker.load_history(self.status, NOW + 60))
        self.assertEqual(blocker.load_history(self.status, NOW + 90000), {})

    @unittest.skipUnless(hasattr(os, "O_NOFOLLOW"), "needs O_NOFOLLOW")
    def test_never_follows_a_symlink(self):
        target = os.path.join(self.dir, "elsewhere.json")
        with open(target, "w", encoding="utf-8") as handle:
            json.dump({"version": 1, "blocks": [wanted("11.22.33.44")]}, handle)
        os.symlink(target, self.requests)
        host = FakeHost()
        status = self.run_once(host)
        self.assertEqual(host.banned, set())
        self.assertTrue(status["errors"])


if __name__ == "__main__":
    unittest.main()
