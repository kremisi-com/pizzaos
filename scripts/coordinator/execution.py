"""Local adapter for the separate Codex automation. No shell inputs from the roadmap."""
import json
import os
from pathlib import Path
import runpy
import sys
import uuid


ACTIVE = ("running", "correction", "verified")


def select(state):
    if state["paused"]:
        return {"state": "paused"}
    active = [r for r in state["tasks"] if r["current"]["stage"] in ACTIVE]
    if len(active) > 1:
        raise ValueError()
    ready = [r for r in state["tasks"] if r["current"]["stage"] == "authorized"
             and r["eligible"] and not r["waiting"]]
    if not active and (not state["open"] or not ready):
        return {"state": "idle", "today": state["today"]}
    row = active[0] if active else min(ready, key=lambda r: (r["task"]["priority"], r["task"]["id"]))
    task = row["task"]
    return {"state": row["current"]["stage"], "task": task, "current": row["current"],
            "waiting": row["waiting"], "today": state["today"],
            "guard": {"id": task["id"], "scope": row["scope"], "expected": row["revision"],
                      "policy": state["policy"]}}


def execute(rpc, payload):
    before = select(rpc("agents_execution"))
    if payload is None:
        return before
    if not before.get("guard") or payload.get("guard") != before["guard"]:
        raise ValueError()
    operation = str(uuid.uuid4())
    change = {**payload["change"], **before["guard"], "operation": operation}
    try:
        rpc("agents_execution", change=change)
    except (OSError, ValueError, KeyError):
        pass
    # The receipt and the current revision must agree. Never repeat an uncertain write.
    after = rpc("agents_execution")
    receipt = next(e for e in after["history"] if e["operation"] == operation)
    row = next(r for r in after["tasks"] if r["task"]["id"] == change["id"])
    if (after["paused"] or after["policy"] != change["policy"] or row["scope"] != change["scope"]
            or row["revision"] != receipt["revision"] or row["current"] != receipt["value"]):
        raise ValueError()
    return {"confirmed": row["current"], "revision": row["revision"]}


if __name__ == "__main__":
    try:
        os.environ.pop("PSModulePath", None)
        api = runpy.run_path(str(Path(__file__).with_name("runner.py")))["rpc"]
        if sys.argv[1:] == ["read"]:
            result = execute(api, None)
        elif sys.argv[1:] == ["report"]:
            result = execute(api, json.loads(sys.stdin.buffer.read().decode("utf-8-sig")))
        else:
            raise ValueError()
        print(json.dumps(result))
    except Exception:
        sys.exit("Esito non confermato. Fermarsi e rileggere.")
