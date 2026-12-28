"""Conservative local check. Only event headers and completion flags are used."""

import datetime as dt
import os
import re
from pathlib import Path

EVENT = re.compile(
    rb'^\{"timestamp":"[^"]+",(?:"ordinal":\d+,)?"type":"event_msg","payload":\{"type":"([^"]+)"'
)
TURN = re.compile(rb'"turn_id":"([0-9a-f-]{36})"')
_finished = {}


def before_boot(header, boot):
    if not boot:
        return False
    stamp = header.split(b'"', 4)[3]
    if not re.fullmatch(rb"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z", stamp):
        return False
    try:
        started = dt.datetime.fromisoformat(stamp.decode("ascii"))
        booted = dt.datetime.strptime(boot.decode("ascii"), "%Y-%m-%dT%H:%M:%S").replace(tzinfo=dt.UTC)
        return started < booted
    except ValueError:
        return False


def finished(path, boot=b""):
    # A missing start, an incomplete write or an unrecognised final record is inconclusive.
    outstanding = set()
    started = set()
    idle = False
    with path.open("rb") as stream:
        for line in stream:
            if not line.endswith(b"\n") or not line.rstrip().endswith(b"}}"):
                return False
            header = line[:320]
            event = EVENT.match(header)
            kind = event[1] if event else None
            if kind == b"thread_settings_applied":
                continue
            idle = False
            if kind not in (b"task_started", b"task_complete", b"turn_aborted"):
                continue
            turn = TURN.search(header)
            if not turn:
                return False
            if kind == b"task_started":
                started.add(turn[1])
                # No process from before this Windows boot can still be running.
                if not before_boot(header, boot):
                    outstanding.add(turn[1])
            else:
                idle = turn[1] in started
                outstanding.discard(turn[1])
    return idle and not outstanding


def snapshot(folder):
    result = {}

    def unavailable(error):
        raise error

    for root, dirs, names in os.walk(folder, onerror=unavailable):
        if any((Path(root) / d).is_symlink() for d in dirs):
            raise OSError("session directory")
        for name in names:
            if name.endswith(".jsonl"):
                path = Path(root) / name
                stat = path.stat()
                result[path] = stat.st_size, stat.st_mtime_ns
    return result


def inactive(folder, boot=b""):
    before = snapshot(folder)
    if not before:
        return False
    for path, stamp in before.items():
        if _finished.get(path) != (stamp, boot):
            if not finished(path, boot):
                return False
            _finished[path] = (stamp, boot)
    return before == snapshot(folder)
