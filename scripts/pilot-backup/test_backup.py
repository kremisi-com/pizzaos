import hashlib
import io
import tempfile
import unittest
from datetime import datetime, date, timezone, timedelta
from pathlib import Path
from unittest.mock import Mock, patch

import archive
import backup
import rehearse


class BackupTests(unittest.TestCase):
    def test_source_pinned(self):
        origin = f"postgresql://test:test@{archive.HOST}/{archive.DATABASE}"
        self.assertEqual(archive.source(origin + "?sslmode=require")["sslmode"], "verify-full")
        for bad in [origin + "?hostaddr=127.0.0.1", origin + "2", origin.replace(archive.HOST, "localhost"),
                    origin + "?service=other", origin + "?options=unsafe"]:
            with self.assertRaises(ValueError):
                archive.source(bad)

    def test_local_date_across_dst(self):
        for day in [date(2027, 3, 28), date(2027, 10, 31)]:
            four = datetime(day.year, day.month, day.day, 4, tzinfo=archive.ROME)
            self.assertEqual(four.astimezone(timezone.utc).hour, 2 if day.month == 3 else 3)
            self.assertEqual(backup.key(day), "daily/" + str(day) + ".age")

    def test_lost_ack_and_conflict(self):
        storage = Mock()
        data = b"age-encryption.org/v1\n" + bytes(200)
        digest = hashlib.sha256(data).hexdigest()
        storage.put_object.side_effect = TimeoutError()
        storage.get_object.side_effect = lambda **kw: dict(Body=io.BytesIO(data), ContentLength=len(data),
                                                          Metadata={"sha256": digest})
        self.assertEqual(backup.publish(storage, date.today(), data), digest)
        self.assertEqual(storage.put_object.call_args.kwargs["IfNoneMatch"], "*")
        with self.assertRaises(ValueError):
            backup.publish(storage, date.today(), data + b"different")
        with self.assertRaises(ValueError):
            backup.publish(storage, date.today(), b"PGDMP")
        self.assertEqual(storage.put_object.call_count, 2)

    def test_existing_object_checked_without_new_dump(self):
        with patch("backup.storage") as storage, patch("backup.capture") as capture, patch("backup.sys.argv", ["backup"]):
            storage.return_value.get_object.return_value = dict(Body=io.BytesIO(b"corrupt"))
            with self.assertRaises(ValueError):
                backup.main()
            capture.assert_not_called()
            storage.return_value.put_object.assert_not_called()

    def test_missing_daily_copy(self):
        with patch("backup.metadata", return_value=None):
            with self.assertRaises(ValueError):
                backup.check(Mock(), date.today(), date.today())

    def test_real_encryption(self):
        with tempfile.TemporaryDirectory() as directory:
            a = Path(directory) / "key"
            b = Path(directory) / "wrong"
            for identity in (a, b):
                archive.run(["age-keygen", "-o", str(identity)])
            pub = archive.run(["age-keygen", "-y", str(a)]).decode().strip()
            data = b"PGDMP" + b"private details" * 100
            blob = archive.encrypt(data, {"format": 1, "sha256": hashlib.sha256(data).hexdigest()}, pub)
            self.assertNotIn(b"private details", blob)
            self.assertEqual(rehearse.decrypt(blob, a)[0], data)
            for identity, content in ((b, blob), (a, blob[:-1])):
                with self.assertRaises(archive.subprocess.CalledProcessError):
                    rehearse.decrypt(content, identity)

    def test_control_rejects_missing_yesterday_and_corruption(self):
        client = Mock()
        today = date.today()
        client.get_paginator.return_value.paginate.return_value = [{"Contents": [
            {"Key": backup.key(today), "LastModified": datetime.now(timezone.utc)}]}]
        client.get_object.return_value = dict(Body=io.BytesIO(b"bad"))
        with self.assertRaises(ValueError):
            backup.check(client, today, today)
        with patch("backup.verified"):
            backup.check(client, today, today)
            with self.assertRaisesRegex(ValueError, "Missing daily"):
                backup.check(client, today, today - timedelta(days=1))

    def test_empty_trust_anchor(self):
        with patch("rehearse.sys.argv", ["restore", "2026-12-19", "", "key"]), patch("rehearse.storage") as storage:
            with self.assertRaises(ValueError):
                rehearse.main()
            storage.assert_not_called()

    def test_delayed_existing_copy(self):
        with patch("backup.datetime") as clock, patch("backup.sys.argv", ["backup"]), \
                patch.dict("os.environ", SCHEDULED="true"), patch("backup.storage"), \
                patch("backup.verified"), patch("builtins.print") as output:
            clock.now.return_value = datetime(2026, 12, 19, 7)
            backup.main()
            self.assertIn("::warning::", output.call_args_list[0].args[0])
            self.assertEqual(output.call_args.args, ("existing", date(2026, 12, 19)))

    def test_incomplete_schema(self):
        db = Mock()
        db.execute.return_value.fetchone.return_value = [list(archive.REQUIRED - {"checkout_idempotency"})]
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            archive.inventory(db)

    def test_pg_dump_restricts_logs_and_passes_no_password_as_argument(self):
        url = f"postgresql://test:fakevalue@{archive.HOST}/{archive.DATABASE}"
        with patch("archive.connect"), patch("archive.snapshot", side_effect=lambda db, dump: dump("ref")), \
                patch("archive.run", side_effect=RuntimeError) as run:
            with self.assertRaises(RuntimeError):
                archive.capture(url, "unused")
            command = run.call_args.args[0]
            self.assertIn("--log-driver=none", command)
            client = archive.source(url)
            self.assertTrue(Path(client["sslrootcert"]).is_file())
            self.assertEqual(client["sslmode"], "verify-full")
            self.assertEqual(run.call_args.kwargs["env"]["PGSSLMODE"], "verify-full")
            self.assertEqual(run.call_args.kwargs["env"]["PGSSLROOTCERT"], "/pizzaos-ca.pem")
            self.assertIn(f"type=bind,src={client['sslrootcert']},dst=/pizzaos-ca.pem,readonly", command)
            self.assertNotIn("fakevalue", " ".join(command))

    def test_remote_docker_is_not_inherited(self):
        with patch.dict("os.environ", DOCKER_HOST="tcp://example.org", DOCKER_CONTEXT="remote"), \
                patch("archive.subprocess.run") as run:
            archive.run(["docker", "version"])
            command = run.call_args.args[0]
            self.assertEqual(command[1], "--host")
            self.assertIn(command[2], ("npipe:////./pipe/docker_engine", "unix:///var/run/docker.sock"))
            self.assertNotIn("DOCKER_HOST", run.call_args.kwargs["env"])
            self.assertNotIn("DOCKER_CONTEXT", run.call_args.kwargs["env"])

    def test_errors_are_classified_without_secrets(self):
        message = "certificate verify failed: private customer data"
        self.assertEqual(backup.failure_category(backup.OperationalError(message)), "connection_tls")
        self.assertEqual(backup.failure_category(
            archive.subprocess.CalledProcessError(1, ["docker"], stderr=message.encode())), "export_tls")
