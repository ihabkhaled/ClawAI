"""Fixture tests for claw-watchdog-collector.py (no root, no docker, no fail2ban needed).

Run: python3 -I -m unittest infra/host/test_claw_watchdog_collector.py   (from the repository root)
"""

import importlib.util
import json
import os
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = importlib.util.spec_from_file_location("collector", os.path.join(HERE, "claw-watchdog-collector.py"))
collector = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(collector)

SS_LISTEN = """tcp   LISTEN 0      4096         0.0.0.0:80        0.0.0.0:*    users:(("docker-proxy",pid=912,fd=7))
tcp   LISTEN 0      4096            [::]:80           [::]:*    users:(("docker-proxy",pid=919,fd=7))
tcp   LISTEN 0      128        127.0.0.54:53        0.0.0.0:*    users:(("systemd-resolve",pid=500,fd=17))
tcp   LISTEN 0      5            0.0.0.0:2224      0.0.0.0:*
udp   UNCONN 0      0       127.0.0.53%lo:53        0.0.0.0:*    users:(("systemd-resolve",pid=500,fd=13))
tcp   ESTAB  0      0       10.0.0.1:22  1.2.3.4:1111
garbage line
"""

SS_ESTAB = """0      0      92.205.176.113:22      41.238.65.31:50519 users:(("sshd",pid=7,fd=4))
0      0       92.205.176.113:44321   142.250.1.1:443 users:(("curl",pid=8,fd=3))
0      0       10.0.0.5:40000         10.0.0.9:5432
0      0       92.205.176.113:80      8.8.8.8:5555
"""

PROC_TCP = """  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000:0050 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1 1 0000000000000000 100 0 0 10 0
   1: 0500A8C0:C350 22D8B85D:01BB 01 00000000:00000000 00:00000000 00000000     0        0 2 1 0000000000000000 100 0 0 10 0
   2: 0500A8C0:0050 0100A8C0:9999 01 00000000:00000000 00:00000000 00000000     0        0 3 1 0000000000000000 100 0 0 10 0
   3: 0500A8C0:C351 0100007F:1F90 01 00000000:00000000 00:00000000 00000000     0        0 4 1 0000000000000000 100 0 0 10 0
"""

F2B_STATUS = "Status\n|- Number of jail:\t2\n`- Jail list:\tsshd, claw-nginx-scan\n"
F2B_JAIL = """Status for the jail: claw-nginx-scan
|- Filter
|  |- Currently failed:\t3
|  |- Total failed:\t900
|  `- File list:\t/var/log/claw-nginx/access.log
`- Actions
   |- Currently banned:\t2
   |- Total banned:\t115
   `- Banned IP list:\t203.0.113.9 198.51.100.7
"""


class ParserTests(unittest.TestCase):
    def test_listening_keeps_tcp_listen_and_udp_unconn_only(self):
        sockets = collector.parse_ss_listening(SS_LISTEN)
        self.assertEqual([(s["proto"], s["port"]) for s in sockets],
                         [("tcp", 80), ("tcp", 80), ("tcp", 53), ("tcp", 2224), ("udp", 53)])
        self.assertEqual(sockets[1]["localAddress"], "::")
        self.assertEqual(sockets[0]["process"], "docker-proxy")
        self.assertIsNone(sockets[3]["process"])
        self.assertEqual(sockets[4]["localAddress"], "127.0.0.53")

    def test_established_counts_all_but_lists_only_host_initiated_public_peers(self):
        count, outbound = collector.parse_ss_established(SS_ESTAB, [22, 80])
        self.assertEqual(count, 4)
        self.assertEqual(outbound, [{"remoteAddress": "142.250.1.1", "remotePort": 443, "process": "curl"}])

    def test_proc_net_tcp_decodes_hex_and_skips_inbound_and_private(self):
        listening, established = collector.parse_proc_net_tcp(PROC_TCP)
        self.assertEqual(listening, [("0.0.0.0", 80)])
        self.assertIn(("93.184.216.34", 443, 50000), established)
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, "42", "net"))
            with open(os.path.join(root, "42", "net", "tcp"), "w", encoding="utf-8") as handle:
                handle.write(PROC_TCP)
            result = collector.container_outbound("claw-memory-service", 42, root)
        self.assertEqual(result, [{"remoteAddress": "93.184.216.34", "remotePort": 443,
                                   "process": "claw-memory-service", "container": "claw-memory-service"}])

    def test_proc_net_tcp_garbage_never_raises(self):
        self.assertEqual(collector.parse_proc_net_tcp("header\nnot a row\n1: zz:zz zz:zz 01\n"), ([], []))
        self.assertEqual(collector.container_outbound("x", 999999, "/nonexistent"), [])

    def test_fail2ban_status(self):
        self.assertEqual(collector.parse_jail_list(F2B_STATUS), ["sshd", "claw-nginx-scan"])
        self.assertEqual(collector.parse_jail_list("nothing"), [])
        jail = collector.parse_jail_status("claw-nginx-scan", F2B_JAIL)
        self.assertEqual((jail["currentlyBanned"], jail["totalBanned"], jail["totalFailed"]), (2, 115, 900))
        self.assertEqual(jail["bannedIPs"], ["203.0.113.9", "198.51.100.7"])

    def test_df_meminfo_who_updates(self):
        df = "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sda1 100 50 50 50% /\n/dev/sdb1 100 90 10 90% /srv/data\nx 1 1 1 1% /var/lib/docker/overlay2/x\n"
        self.assertEqual(collector.parse_df(df), [{"mount": "/", "usedPercent": 50}, {"mount": "/srv/data", "usedPercent": 90}])
        self.assertEqual(collector.parse_meminfo("MemTotal: 1000 kB\nMemAvailable: 250 kB\n"), {"usedPercent": 75.0})
        self.assertEqual(collector.parse_meminfo(""), {"usedPercent": 0})
        self.assertEqual(collector.parse_who("ihab pts/0 2026-12-06 10:00 (41.238.65.31)\nroot tty1 2026-12-06 09:00\n"),
                         [{"user": "ihab", "from": "41.238.65.31"}, {"user": "root", "from": ""}])
        self.assertEqual(collector.parse_security_updates("5 updates can be applied immediately.\n2 of these updates are security updates.\n"), 2)
        self.assertIsNone(collector.parse_security_updates("nothing"))

    def test_container_shape(self):
        info = {"Id": "a" * 64, "Name": "/claw-nginx", "RestartCount": 3,
                "State": {"Status": "running", "OOMKilled": False, "ExitCode": 0, "StartedAt": "t", "Pid": 77, "Health": {"Status": "healthy"}},
                "Config": {"Image": "nginx", "User": ""}, "HostConfig": {"Privileged": False, "NetworkMode": "bridge"},
                "NetworkSettings": {"Ports": {"80/tcp": [{"HostIp": "0.0.0.0", "HostPort": "80"}], "81/tcp": None}},
                "Mounts": [{"Source": "/a", "Destination": "/b", "RW": False}]}
        shaped = collector.shape_container(info, "Up 2 hours")
        self.assertEqual(shaped["name"], "claw-nginx")
        self.assertEqual(shaped["ports"], ["0.0.0.0:80->80/tcp"])
        self.assertEqual(shaped["health"], "healthy")
        self.assertNotIn("_pid", collector.public_containers([shaped])[0])


LOG_HEAD = "2026-12-06 10:00:00,001 fail2ban.server         [101]: INFO    Jail 'sshd' started\n"


class EventTailTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.log = os.path.join(self.dir.name, "fail2ban.log")
        self.state = os.path.join(self.dir.name, "state.json")
        self.tail = collector.EventTail(self.log, self.state)

    def tearDown(self):
        self.dir.cleanup()

    def append(self, text):
        with open(self.log, "a", encoding="utf-8") as handle:
            handle.write(text)

    def test_first_run_starts_at_end_then_reads_new_bans(self):
        self.append(LOG_HEAD + "2026-12-06 10:00:02,000 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.113.1\n")
        self.assertEqual(self.tail.poll(), [])
        self.append("2026-12-06 10:05:00,500 fail2ban.actions        [101]: NOTICE  [claw-nginx-scan] Ban 203.0.113.9\n"
                    "2026-12-06 10:06:00,000 fail2ban.actions        [101]: NOTICE  [claw-nginx-scan] Unban 203.0.113.9\n"
                    "2026-12-06 10:07:00,000 fail2ban.actions        [101]: NOTICE  [sshd] Restore Ban 203.0.113.5\n"
                    "2026-12-06 10:08:00,000 fail2ban.actions        [101]: NOTICE  [sshd] 203.0.113.5 already banned\n"
                    "2026-12-06 10:09:00,000 fail2ban.actions        [101]: NOTICE  [sshd] Ban not-an-ip\n"
                    "total garbage\n")
        events = self.tail.poll()
        self.assertEqual([(e["jail"], e["action"], e["ip"]) for e in events],
                         [("claw-nginx-scan", "ban", "203.0.113.9"), ("claw-nginx-scan", "unban", "203.0.113.9"),
                          ("sshd", "restore", "203.0.113.5")])
        self.assertTrue(events[0]["ts"].endswith(":00.500Z"))
        self.assertEqual(self.tail.poll(), [])

    def test_found_lines_count_failures_for_the_next_ban_only(self):
        self.append(LOG_HEAD)
        self.tail.poll()
        found = "2026-12-06 10:00:0%d,000 fail2ban.filter         [101]: INFO    [sshd] Found 203.0.113.7 - 2026-12-06 10:00:0%d\n"
        self.append("".join(found % (i % 10, i % 10) for i in range(10)))
        self.append("2026-12-06 10:00:59,000 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.113.7\n"
                    "2026-12-06 10:01:59,000 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.113.7\n")
        events = self.tail.poll()
        self.assertEqual([e["failures"] for e in events], [10, 0])

    def test_partial_last_line_waits_for_its_newline(self):
        self.append(LOG_HEAD)
        self.tail.poll()
        self.append("2026-12-06 10:05:00,500 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.1")
        self.assertEqual(self.tail.poll(), [])
        self.append("13.4\n")
        self.assertEqual([e["ip"] for e in self.tail.poll()], ["203.0.113.4"])

    def test_rotation_drains_the_old_file_then_reads_the_new_one(self):
        self.append(LOG_HEAD)
        self.tail.poll()
        self.append("2026-12-06 23:59:59,000 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.113.1\n")
        os.replace(self.log, self.log + ".1")  # logrotate: the old inode becomes .1 before we looked again
        self.append("2026-12-07 00:00:01,000 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.113.2\n")
        self.assertEqual([e["ip"] for e in self.tail.poll()], ["203.0.113.1", "203.0.113.2"])

    def test_truncation_restarts_from_the_beginning(self):
        self.append(LOG_HEAD * 5)
        self.tail.poll()
        with open(self.log, "w", encoding="utf-8") as handle:
            handle.write("2026-12-07 00:00:01,000 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.113.2\n")
        self.assertEqual([e["ip"] for e in self.tail.poll()], ["203.0.113.2"])

    def test_state_survives_a_restart_so_nothing_is_lost_or_repeated(self):
        self.append(LOG_HEAD)
        self.tail.poll()
        self.append("2026-12-06 10:05:00,500 fail2ban.actions        [101]: NOTICE  [sshd] Ban 203.0.113.4\n")
        again = collector.EventTail(self.log, self.state)
        self.assertEqual([e["ip"] for e in again.poll()], ["203.0.113.4"])
        self.assertEqual(collector.EventTail(self.log, self.state).poll(), [])

    def test_missing_log_is_quiet(self):
        self.assertEqual(self.tail.poll(), [])


class AuthLogMirrorTests(unittest.TestCase):
    """The watchdog reads a copy of auth.log from the collector directory, so a rotation can never blind it."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.source = os.path.join(self.dir.name, "auth.log")
        self.out = os.path.join(self.dir.name, "out")
        os.mkdir(self.out)
        self.copy = os.path.join(self.out, "auth.log")
        self.state = os.path.join(self.out, ".auth-state.json")
        self.mirror = collector.AuthLogMirror(self.source, self.copy, self.state)

    def tearDown(self):
        self.dir.cleanup()

    def write(self, text, path=None, mode="a"):
        with open(path or self.source, mode, encoding="utf-8", newline="") as handle:
            handle.write(text)

    def copied(self, path=None):
        with open(path or self.copy, encoding="utf-8", newline="") as handle:
            return handle.read()

    def test_first_run_starts_at_the_end_then_copies_new_lines(self):
        self.write("old line\n")
        self.mirror.poll()
        self.assertEqual(self.copied(), "")
        self.write("sshd: new login\n")
        self.mirror.poll()
        self.mirror.poll()
        self.assertEqual(self.copied(), "sshd: new login\n")

    def test_a_rotation_loses_nothing_and_later_lines_still_arrive(self):
        self.write("old\n")
        self.mirror.poll()
        self.write("before rotation\n")
        os.replace(self.source, self.source + ".1")
        self.write("after rotation\n")
        self.mirror.poll()
        self.write("much later\n")
        self.mirror.poll()
        self.assertEqual(self.copied(), "before rotation\nafter rotation\nmuch later\n")

    def test_the_old_file_is_followed_while_the_new_one_is_still_empty(self):
        self.write("old\n")
        self.mirror.poll()
        os.replace(self.source, self.source + ".1")
        self.write("", mode="w")  # logrotate `create`: the syslog daemon has not reopened yet
        self.write("written to the old file\n", path=self.source + ".1")
        self.mirror.poll()
        self.write("first line of the new file\n")
        self.mirror.poll()
        self.assertEqual(self.copied(), "written to the old file\nfirst line of the new file\n")

    def test_truncating_the_source_empties_the_copy_so_the_watchdog_sees_it(self):
        self.write("old\n")
        self.mirror.poll()
        self.write("a login someone wants gone\n" * 5)
        self.mirror.poll()
        self.write("x\n", mode="w")
        self.mirror.poll()
        self.assertEqual(self.copied(), "")  # one pass left empty: the reader must be able to see it shrink
        self.mirror.poll()
        self.assertEqual(self.copied(), "x\n")

    def test_a_partial_last_line_waits_for_its_newline(self):
        self.write("old\n")
        self.mirror.poll()
        self.write("half a li")
        self.mirror.poll()
        self.assertEqual(self.copied(), "")
        self.write("ne\n")
        self.mirror.poll()
        self.assertEqual(self.copied(), "half a line\n")

    def test_a_line_longer_than_one_read_never_stalls_the_copy(self):
        self.write("old\n")
        self.mirror.poll()
        self.write("y" * (collector.AUTH_READ_CHUNK_BYTES + 10) + "\nnext\n")
        self.mirror.poll()
        self.assertTrue(self.copied().endswith("y\nnext\n"))

    def test_state_survives_a_restart_including_a_rotation_while_stopped(self):
        self.write("old\n")
        self.mirror.poll()
        self.write("while stopped\n")
        os.replace(self.source, self.source + ".1")
        self.write("new file\n")
        collector.AuthLogMirror(self.source, self.copy, self.state).poll()
        collector.AuthLogMirror(self.source, self.copy, self.state).poll()
        self.assertEqual(self.copied(), "while stopped\nnew file\n")

    def test_the_copy_rotates_by_rename_keeping_one_old_file(self):
        self.write("old\n")
        self.mirror.poll()
        with open(self.copy, "ab") as handle:
            handle.write(b"z" * (collector.AUTH_MIRROR_MAX_BYTES + 1))
        self.write("fresh\n")
        self.mirror.poll()
        self.assertEqual(self.copied(), "fresh\n")
        self.assertTrue(os.path.exists(self.copy + ".1"))

    def test_every_successful_pass_refreshes_the_copy_and_a_failed_one_does_not(self):
        self.write("old\n")
        self.mirror.poll()
        os.utime(self.copy, (1000, 1000))
        self.mirror.poll()
        self.assertGreater(os.stat(self.copy).st_mtime, 1000)
        os.utime(self.copy, (1000, 1000))
        os.remove(self.source)
        with self.assertRaises(OSError):
            self.mirror.poll()
        self.assertEqual(os.stat(self.copy).st_mtime, 1000)

    @unittest.skipIf(os.name == "nt", "POSIX permissions")
    def test_the_copy_has_the_readers_of_the_source_and_nobody_else(self):
        self.write("old\n")
        self.mirror.poll()
        info = os.stat(self.copy)
        self.assertEqual(info.st_mode & 0o777, 0o640)
        self.assertEqual(info.st_gid, os.stat(self.source).st_gid)

    def test_the_cycle_reports_a_missing_sign_in_log_as_a_failed_part(self):
        tail = collector.EventTail(os.path.join(self.out, "none.log"), os.path.join(self.out, "s.json"))
        errors = collector.run_cycle(self.out, tail, self.mirror)
        self.assertIn("auth-log", errors)
        self.assertFalse(os.path.exists(self.copy))


class SubprocessSafetyTests(unittest.TestCase):
    def test_private_dir_check_accepts_only_root_owned_non_writable_dirs(self):
        import stat
        ok = stat.S_IFDIR | 0o700
        self.assertIsNone(collector.private_dir_problem(ok, 0))
        self.assertIn("owned by uid 1000", collector.private_dir_problem(ok, 1000))
        self.assertIn("writable", collector.private_dir_problem(stat.S_IFDIR | 0o770, 0))
        self.assertIn("writable", collector.private_dir_problem(stat.S_IFDIR | 0o707, 0))
        self.assertIn("not a real directory", collector.private_dir_problem(stat.S_IFLNK | 0o777, 0))
        self.assertIn("not a real directory", collector.private_dir_problem(stat.S_IFREG | 0o600, 0))

    def test_ensure_docker_config_refuses_a_directory_of_another_owner(self):
        with tempfile.TemporaryDirectory() as out:
            wrong_owner = os.stat(out).st_uid + 1  # whoever runs the test is not "expected"
            with self.assertRaises(RuntimeError):
                collector.ensure_docker_config(out, expected_uid=wrong_owner)
            self.assertTrue(os.path.isdir(os.path.join(out, ".docker")))

    def test_docker_is_refused_without_a_verified_config_dir(self):
        collector.DOCKER_CONFIG_STATE["dir"] = None
        with self.assertRaises(RuntimeError):
            collector.run(["docker", "ps"])

    def test_binaries_resolve_to_absolute_system_paths_only(self):
        with self.assertRaises(RuntimeError):
            collector.resolve_binary("definitely-not-a-binary")

    def test_failed_config_check_writes_the_marker_and_skips_docker(self):
        with tempfile.TemporaryDirectory() as out:
            real = collector.ensure_docker_config
            collector.ensure_docker_config = lambda d, expected_uid=0: real(d, expected_uid=os.stat(d).st_uid + 1)
            try:
                tail = collector.EventTail(os.path.join(out, "n.log"), os.path.join(out, "s.json"))
                errors = collector.run_cycle(out, tail)
            finally:
                collector.ensure_docker_config = real
            self.assertIn("docker", errors)
            self.assertTrue(os.path.exists(os.path.join(out, "collector-error.json")))
            self.assertFalse(os.path.exists(os.path.join(out, "docker.json")))


class OutputTests(unittest.TestCase):
    def test_atomic_json_has_contract_fields_and_no_tmp_left(self):
        with tempfile.TemporaryDirectory() as out:
            collector.write_json_atomic(out, "network.json", {"listening": []})
            body = json.load(open(os.path.join(out, "network.json"), encoding="utf-8"))
            self.assertEqual(body["collectorVersion"], collector.COLLECTOR_VERSION)
            self.assertRegex(body["collectedAt"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")
            self.assertEqual(os.listdir(out), ["network.json"])

    def test_events_file_rotates_at_the_limit_keeping_one_old_file(self):
        with tempfile.TemporaryDirectory() as out:
            path = os.path.join(out, "fail2ban-events.jsonl")
            collector.append_events(path, [{"ts": "t", "jail": "j", "action": "ban", "ip": "1.1.1.1"}])
            with open(path, "ab") as handle:
                handle.write(b"x" * (collector.EVENTS_MAX_BYTES + 1))
            collector.append_events(path, [{"ts": "t", "jail": "j", "action": "ban", "ip": "2.2.2.2"}])
            self.assertTrue(os.path.exists(path + ".1"))
            self.assertEqual(open(path, encoding="utf-8").read().count("\n"), 1)

    def test_a_failing_part_is_reported_and_its_file_is_not_written(self):
        with tempfile.TemporaryDirectory() as out:
            tail = collector.EventTail(os.path.join(out, "none.log"), os.path.join(out, "s.json"))
            errors = collector.run_cycle(out, tail)  # no docker/ss/fail2ban here (or Windows): parts fail, loop survives
            self.assertIn("collector.json", os.listdir(out))
            for name in errors:
                if name != "fail2ban-events":
                    self.assertFalse(os.path.exists(os.path.join(out, name + ".json")), name)


if __name__ == "__main__":
    unittest.main()
