import datetime as dt
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import runner


class Coordinator(unittest.TestCase):
    def test_schedule(self):
        now = dt.datetime.now(dt.timezone.utc)
        self.assertTrue(all(runner.due({"id": name}, "sha", now) for name in runner.SCHEDULE))
        for name in runner.SCHEDULE:
            profile = {"id": name, "reviewedAt": now.isoformat(), "revision": "sha"}
            self.assertEqual(runner.due(profile, "sha", now), name == "operations")
            self.assertTrue(runner.due(profile, "next", now + dt.timedelta(days=8)))

    def test_lost_confirmation(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(runner, "HOME", Path(directory)), \
                patch.object(runner, "rpc") as rpc, patch.object(runner, "audit") as audit:
            pending = Path(directory) / "pending.json"
            pending.write_text("{")
            rpc.side_effect = [{"state": "claimed", "report": {}}, TimeoutError(), {"state": "closed"}]
            audit.return_value = {"failed": True}
            with self.assertRaises(TimeoutError):
                runner.tick("exe")
            attempt = json.loads(pending.read_text())["attempt"]
            runner.tick("exe")
            self.assertFalse(pending.exists())
            rpc.assert_called_with("agents_claim", attempt=attempt)
            audit.assert_called_once()

    def test_app_closed(self):
        with patch.object(runner, "desktop", return_value=None), patch.object(runner, "analyze") as analyze, \
                patch.object(runner, "git", return_value='developer_instructions = "test"'), \
                patch.object(runner, "sources", return_value=("sha", {})):
            with self.assertRaises(runner.AppClosed):
                runner.audit("exe", {"objectives": [], "tasks": [], "agents": [{"id": "operations", "assessment": "ok"}]})
            analyze.assert_not_called()
