"""Supervised daily wake and guarded hibernation of Andrea's Windows session."""

import datetime as dt
import json
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPException
from pathlib import Path

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import runner

DEFAULT = {
    "enabled": True,
    "wake": "08:00",
    "start": "23:00",
    "idle": 30,
    "warning": 60,
    "interval": 15,
    "cutoff": 60,
}
CACHE = runner.HOME / "power-plan.json"
BOUNDS = {"idle": (1, 720), "warning": (30, 300), "interval": (5, 120), "cutoff": (15, 240)}


def minutes(clock):
    if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", clock, re.ASCII):
        raise ValueError("clock")
    return int(clock[:2]) * 60 + int(clock[3:])


def validate(plan):
    if set(plan) != set(DEFAULT) or type(plan["enabled"]) is not bool:
        raise ValueError("plan")
    for field, (low, high) in BOUNDS.items():
        if type(plan[field]) is not int or not low <= plan[field] <= high:
            raise ValueError(field)
    wake, start = minutes(plan["wake"]), minutes(plan["start"])
    if (
        not 180 <= wake < start
        or 1440 - start + wake < plan["cutoff"]
        or plan["interval"] * 60 <= plan["warning"]
    ):
        raise ValueError("schedule")
    return plan


def schedule(plan, local):
    # Civil minutes determine the slot. Windows supplies the UTC offset of the target date.
    now = local.hour * 60 + local.minute
    wake, start = minutes(plan["wake"]), minutes(plan["start"])
    morning = local.date() + dt.timedelta(days=int(now >= wake))
    when = dt.datetime.combine(morning, dt.time.fromisoformat(plan["wake"]))
    offset = now + (1440 if now < wake else 0) - start
    active = 0 <= offset <= 1440 - start + wake - plan["cutoff"]
    slot = (morning.isoformat(), offset, local.fold) if active and offset % plan["interval"] == 0 else None
    return morning.isoformat(), when.timestamp(), slot


def read_plan():
    try:
        return validate(json.loads(CACHE.read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError):
        return DEFAULT


def contact(reason, revision):
    sent = dt.datetime.now(dt.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    report = {"reason": reason, "revision": revision, "observedAt": sent}
    state = runner.rpc("agents_power", **report)
    validate(state["plan"])
    if (
        state["contact"] != report
        or type(state["revision"]) is not int
        or state["revision"] <= 0
        or type(state["hold"]) is not bool
        or type(state["busy"]) is not bool
        or abs(dt.datetime.fromisoformat(state["now"]).timestamp() - time.time()) > 10
        or state["night"] != schedule(state["plan"], dt.datetime.now())[0]
    ):
        raise ValueError("unconfirmed")
    return state


class Supervisor:
    def __init__(self, windows, timer):
        self.windows = windows
        self.timer = timer
        self.plan = read_plan()
        self.revision = 0
        self.tried = set()
        self.reason = "sync"

    def apply(self):
        target = schedule(self.plan, dt.datetime.now())[1] if self.plan["enabled"] else None
        self.timer.apply(target)
        return target

    def sync(self, reason):
        state = contact(reason, self.revision)
        self.reason = reason
        if self.plan != state["plan"] or not self.revision:
            self.plan = state["plan"]
            self.apply()
            temp = CACHE.with_suffix(".tmp")
            temp.write_text(json.dumps(self.plan), encoding="utf-8")
            temp.replace(CACHE)
        self.revision = state["revision"]
        return state

    def fresh(self, state, night, target):
        return (
            state["revision"] == self.revision
            and state["plan"] == self.plan
            and not state["hold"]
            and not state["busy"]
            and state["night"] == night
            and schedule(self.plan, dt.datetime.now())[:2] == (night, target)
        )

    def guard(self, night, target):
        if not self.timer.verified(target) or schedule(self.plan, dt.datetime.now())[:2] != (night, target):
            return "unknown"
        return self.windows.blocker(self.plan["idle"])

    def attempt(self, night, target):
        blocked = self.guard(night, target)
        if blocked:
            return blocked
        cancelled = threading.Event()
        done = threading.Event()

        def monitor():
            while not done.wait(5):
                if not self.fresh(contact("warning", self.revision), night, target) or self.windows.blocker(
                    self.plan["idle"]
                ):
                    cancelled.set()
                    return

        if not self.fresh(contact("warning", self.revision), night, target):
            return "cancelled"
        with ThreadPoolExecutor(max_workers=1) as pool:
            worker = pool.submit(monitor)
            start = time.time()
            try:
                self.windows.warning(self.plan["warning"], cancelled)
            finally:
                done.set()
            worker.result()
        elapsed = time.time() - start
        if cancelled.is_set() or not self.plan["warning"] <= elapsed <= self.plan["warning"] + 15:
            return "cancelled"
        blocked = self.guard(night, target)
        if blocked:
            return blocked
        final_wall, final_tick = time.time(), time.monotonic()
        if not self.fresh(contact("ready", self.revision), night, target):
            return "cancelled"
        if self.guard(night, target):
            return "cancelled"
        if not 0 <= time.time() - final_wall <= 10 or time.monotonic() - final_tick > 10:
            return "cancelled"
        self.windows.hibernate()
        return "ready"

    def cycle(self):
        try:
            self.apply()
        except (OSError, RuntimeError):
            self.reason = "unknown"
        previous = self.revision
        state = self.sync(self.reason)
        night, target, slot = schedule(self.plan, dt.datetime.now())
        self.tried = {entry for entry in self.tried if entry[0] == night}
        self.apply()
        if not self.plan["enabled"]:
            reason = "disabled"
        elif not self.windows.italian_clock() or not self.timer.verified(target):
            reason = "unknown"
        elif state["hold"]:
            reason = "hold"
        elif state["busy"]:
            reason = "work"
        elif slot and slot not in self.tried:
            self.tried.add(slot)
            reason = self.attempt(night, target)
            if reason == "ready":
                self.reason = "sync"
                return
        elif (
            minutes(self.plan["wake"])
            <= minutes(dt.datetime.now().strftime("%H:%M"))
            < minutes(self.plan["start"])
        ):
            reason = "day"
        elif self.reason in ("windows", "input", "codex", "cancelled", "unknown", "work"):
            reason = self.reason
        else:
            reason = "waiting"
        if previous != self.revision or reason != self.reason:
            self.sync(reason)

    def run(self):
        while True:
            try:
                self.cycle()
            except (
                OSError,
                RuntimeError,
                HTTPException,
                subprocess.SubprocessError,
                LookupError,
                ValueError,
                TypeError,
                AttributeError,
                OverflowError,
                ImportError,
            ) as error:
                self.reason = "unknown"
                try:
                    (runner.HOME / "power-error.txt").write_text(
                        f"{dt.datetime.now()} {type(error).__name__}"
                    )
                except OSError:
                    pass
            time.sleep(max(1, 60 - time.time() % 60))


def main():
    import msvcrt

    import windows_power

    with (runner.HOME / "power.lock").open("a+b") as lock:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        timer = windows_power.Timer()
        try:
            Supervisor(windows_power, timer).run()
        finally:
            timer.close()


if __name__ == "__main__":
    main()
