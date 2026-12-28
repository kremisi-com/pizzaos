import datetime as dt
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import codex_idle
import pc_power as pc


class DailyPlan(unittest.TestCase):
    def test_every_minute(self):
        for date in (dt.date(2026, 12, 28), dt.date(2027, 3, 28), dt.date(2027, 10, 31)):
            for minute in range(1440):
                now = dt.datetime.combine(date, dt.time()) + dt.timedelta(minutes=minute)
                night, target, slot = pc.schedule(pc.DEFAULT, now)
                when = dt.datetime.fromtimestamp(target)
                self.assertEqual(when.time(), dt.time(8))
                self.assertEqual(night, when.date().isoformat())
                self.assertEqual(when.date(), date + dt.timedelta(days=int(minute >= 480)))
                self.assertEqual(bool(slot), (minute >= 1380 or minute <= 420) and minute % 15 == 0)

    def test_bounds_and_types(self):
        for change in (
            dict(enabled=1),
            dict(wake="25:00"),
            dict(wake="23:00"),
            dict(idle=False),
            dict(start="07:00"),
            dict(cutoff=0),
            dict(warning=300, interval=5),
            dict(command="sleep"),
        ):
            with self.assertRaises((ValueError, TypeError)):
                pc.validate({**pc.DEFAULT, **change})

    def test_only_confirmed_idle(self):
        with tempfile.TemporaryDirectory() as name:
            folder = Path(name)
            path = folder / "rollout-a.jsonl"

            def event(kind, letter="a"):
                data = {
                    "timestamp": "now",
                    "ordinal": 0,
                    "type": "event_msg",
                    "payload": {"type": kind, "turn_id": letter * 36},
                }
                return json.dumps(data, separators=(",", ":")) + "\n"

            self.assertFalse(codex_idle.inactive(folder))
            start = event("task_started")
            for data in (
                start,
                event("task_complete"),
                start + event("task_complete", "b"),
                start + event("task_complete") + "malformed",
                start + event("unknown"),
            ):
                path.write_text(data)
                self.assertFalse(codex_idle.inactive(folder))
            path.write_text(start + event("task_complete"))
            self.assertTrue(codex_idle.inactive(folder))
            other = folder / "rollout-b.jsonl"
            other.write_text(start)
            self.assertFalse(codex_idle.inactive(folder))
            other.write_text(start + event("turn_aborted"))
            self.assertTrue(codex_idle.inactive(folder))

    def test_no_stale_contact(self):
        with patch.object(pc.runner, "rpc", return_value={"contact": None, "plan": pc.DEFAULT}):
            with self.assertRaises(ValueError):
                pc.contact("day", 1)


class Guard(unittest.TestCase):
    def setUp(self):
        self.windows = Mock()
        self.windows.blocker.return_value = None
        self.timer = Mock()
        with patch.object(pc, "read_plan", return_value=pc.DEFAULT):
            self.worker = pc.Supervisor(self.windows, self.timer)
        self.worker.revision = 2
        self.night, self.target, _ = pc.schedule(pc.DEFAULT, dt.datetime.now())
        self.state = dict(plan=pc.DEFAULT, revision=2, night=self.night, busy=False, hold=False)
        self.contact = patch.object(pc, "contact", return_value=self.state).start()
        self.addCleanup(patch.stopall)

    def attempt(self, duration=60):
        with patch.object(pc.time, "time", side_effect=[1000, 1000 + duration]):
            return self.worker.attempt(self.night, self.target)

    def test_success_only_after_full_warning_and_rechecks(self):
        self.assertEqual(self.attempt(), "ready")
        self.windows.hibernate.assert_called_once_with()
        self.assertEqual(self.windows.warning.call_args.args[0], 60)
        self.assertEqual(self.contact.call_args_list[-1].args, ("ready", 2))
        self.assertGreaterEqual(self.windows.blocker.call_count, 2)

    def test_cancel_from_pc_or_panel_and_late_work(self):
        self.windows.warning.side_effect = lambda _, cancelled: cancelled.set()
        self.assertEqual(self.attempt(), "cancelled")
        self.windows.warning.side_effect = None
        self.assertEqual(self.attempt(59), "cancelled")
        for change in (dict(hold=True), dict(busy=True), dict(revision=3), dict(night="other")):
            self.contact.side_effect = [self.state, {**self.state, **change}]
            self.assertEqual(self.attempt(), "cancelled")
        self.contact.side_effect = [self.state, TimeoutError()]
        with self.assertRaises(TimeoutError):
            self.attempt()
        self.windows.hibernate.assert_not_called()

    def test_fail_closed(self):
        self.timer.verified.return_value = False
        self.assertEqual(self.attempt(), "unknown")
        self.timer.verified.return_value = True
        for reason in ("windows", "work", "input", "unknown", "codex"):
            self.windows.blocker.side_effect = [reason]
            self.assertEqual(self.attempt(), reason)
            self.windows.blocker.side_effect = [None, None, reason]
            self.assertEqual(self.attempt(), "cancelled")
        self.windows.hibernate.assert_not_called()

    def test_offline_keeps_wake_timer(self):
        self.contact.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.worker.cycle()
        self.timer.apply.assert_called_once_with(self.target)
        self.windows.hibernate.assert_not_called()

    def test_disable_and_override(self):
        with patch.object(self.worker, "sync", return_value={**self.state, "hold": True}):
            self.worker.cycle()
            self.worker.plan = {**pc.DEFAULT, "enabled": False}
            self.worker.cycle()
        self.timer.apply.assert_called_with(None)
        self.windows.hibernate.assert_not_called()
