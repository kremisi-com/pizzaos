"""Transfer a verified Sheets projection through the installed private publisher."""
from http.client import HTTPException
import json
import re
from pathlib import Path
import runpy
import sys


def contains_contact(value, plan_quotas=False):
    if plan_quotas:
        value = value.replace("50 / 200 / 500", "#").replace("500 / 2.500 / 10.000", "#")
    return bool(re.search(r"@|(?:[0-9][\s()./\u2010-\u2015-]*){7}[0-9]", value))


def project(payload, current):
    if set(payload) != {"expected", "modifiedAt", "total", "rows", "assignments"}:
        raise ValueError()
    if not isinstance(payload["modifiedAt"], str) or not payload["modifiedAt"]:
        raise ValueError()
    if not isinstance(payload["assignments"], dict) or type(payload["total"]) is not int:
        raise ValueError()
    if len(payload["rows"]) != payload["total"] or payload["total"] < 77:
        raise ValueError()
    known = {task["id"]: task for task in current["tasks"]}
    tasks = []
    added = set()
    for row in payload["rows"]:
        if not isinstance(row, list) or not all(isinstance(s, str) and s.strip() and "\ufeff" not in s for s in row):
            raise ValueError()
        key, priority, title, criterion, dependencies, status = (s.strip() for s in row)
        # The registry excludes contact details, including functional mailboxes.
        if key == "T078":
            title = title.removesuffix(" (agent@pizzaos.app)")
            criterion = criterion.replace("escalation a info@pizzaos.app,", "escalation all’assistenza umana,")
        if (contains_contact(criterion, key == "T052")
                or any(contains_contact(field) for field in (key, priority, title, dependencies, status))):
            raise ValueError()
        if key in known:
            owner, collaborators = known[key]["owner"], known[key]["collaborators"]
        else:
            added.add(key)
            team = payload["assignments"][key]
            if not isinstance(team, list) or not team or not all(isinstance(s, str) and s and not contains_contact(s) for s in team):
                raise ValueError()
            owner, *collaborators = team
        tasks.append(dict(id=key, priority=priority, title=title, criterion=criterion,
                          dependencies=dependencies, status=status, owner=owner, collaborators=collaborators))
    ids = {task["id"] for task in tasks}
    if len(ids) != len(tasks) or not known.keys() <= ids or added != payload["assignments"].keys():
        raise ValueError()
    return tasks


def transfer(rpc, payload):
    current = rpc("agents_roadmap_read")
    if payload is None:
        return dict(version=current["version"], ids=[task["id"] for task in current["tasks"]])
    if current["version"] != payload["expected"]:
        raise ValueError()
    tasks = project(payload, current)
    if current["tasks"] != tasks or current.get("modifiedAt") != payload["modifiedAt"]:
        try:
            result = rpc("agents_roadmap_sync", expected=payload["expected"],
                         modifiedAt=payload["modifiedAt"], tasks=tasks)
        except (OSError, ValueError, KeyError, HTTPException):
            result = None
        if result is not None and result["state"] != "confirmed":
            raise ValueError()
        current = rpc("agents_roadmap_read")
        if current["tasks"] != tasks or current.get("modifiedAt") != payload["modifiedAt"]:
            raise ValueError()
    return dict(state="confirmed", total=len(tasks), version=current["version"])


if __name__ == "__main__":
    try:
        publisher = runpy.run_path(str(Path(__file__).with_name("runner.py")))["rpc"]
        if sys.argv[1:] == ["read"]:
            data = None
        elif sys.argv[1:] == ["sync"]:
            data = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
            if not isinstance(data, dict):
                raise ValueError()
        else:
            raise ValueError()
        print(json.dumps(transfer(publisher, data)))
    except Exception:
        sys.exit("Sincronizzazione non confermata. Rileggere registro e foglio.")
