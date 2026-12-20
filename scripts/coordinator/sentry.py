"""Installed alongside runner.py. No scheduling or access to raw diagnostic data."""
import json
from pathlib import Path
import runpy
import sys


def main():
    rpc = runpy.run_path(str(Path(__file__).with_name("runner.py")))["rpc"]
    action, *args = sys.argv[1:]
    if action == "read" and not args:
        result = rpc("sentry_read")
    elif action == "report" and not args:
        result = rpc("sentry_report", **json.loads(sys.stdin.buffer.read().decode("utf-8-sig")))
    else:
        raise ValueError()
    if result["mode"] not in ("automatic", "monitor", "assisted") or type(result["revision"]) is not int:
        raise ValueError()
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Sentry non disponibile")
