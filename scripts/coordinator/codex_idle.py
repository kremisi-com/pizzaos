"""Conservative local check. Only event headers and completion flags are used."""

from pathlib import Path
import os
import re

EVENT = re.compile(
    rb'^\{"timestamp":"[^"]+",(?:"ordinal":\d+,)?"type":"event_msg","payload":\{"type":"([^"]+)"'
)
TURN = re.compile(rb'"turn_id":"([0-9a-f-]{36})"')
_finished = {}


def finished(path):
    # A missing start, an incomplete write or an unrecognised final record is inconclusive.
    last = None
    idle = False
    with path.open("rb") as stream:
        for line in stream:
            if not line.endswith(b"\n"):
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
                last = turn[1]
            else:
                idle = last == turn[1]
    return idle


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


def inactive(folder):
    before = snapshot(folder)
    if not before:
        return False
    for path, stamp in before.items():
        if _finished.get(path) != stamp:
            if not finished(path):
                return False
            _finished[path] = stamp
    return before == snapshot(folder)
