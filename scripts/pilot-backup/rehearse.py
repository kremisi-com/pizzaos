"""Restore only inside a fresh isolated cluster. Never open it to the application."""
import argparse
from contextlib import contextmanager
import hashlib
import io
import json
from pathlib import Path
import secrets
import re
import subprocess
import sys
import tarfile
import time
from datetime import date, datetime

from archive import IMAGE, REQUIRED, TABLES, CONSTRAINTS, SETTINGS, SEQUENCES, ROME, run, table_query
from backup import storage, verified, key


def decrypt(blob, identity):
    data = run(["age", "-d", "-i", str(identity)], blob)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:") as archive:
        if [m.name for m in archive] != ["dump", "manifest.json"] or not all(m.isfile() for m in archive):
            raise ValueError("Invalid bundle")
        dump = archive.extractfile("dump").read()
        manifest = json.load(archive.extractfile("manifest.json"))
    if manifest["format"] != 1 or hashlib.sha256(dump).hexdigest() != manifest["sha256"]:
        raise ValueError("Unexpected content")
    return dump, manifest


SEQUENCE_CHECK = """
DO $$ DECLARE r record; invalid boolean;
BEGIN
  FOR r IN SELECT s.relname seq,t.relname tab,a.attname col
    FROM pg_class s JOIN pg_depend d ON d.objid=s.oid AND d.classid='pg_class'::regclass
    JOIN pg_class t ON t.oid=d.refobjid JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid
    WHERE s.relkind='S' AND s.relnamespace='public'::regnamespace AND d.deptype IN ('a','i')
  LOOP
    EXECUTE format('SELECT max(%I) >= (SELECT last_value + is_called::int FROM public.%I) FROM public.%I',
                   r.col, r.seq, r.tab) INTO invalid;
    IF invalid THEN RAISE EXCEPTION 'Stale sequence'; END IF;
  END LOOP;
END $$;
"""


@contextmanager
def disposable(*, offline=False):
    name = "pizzaos-rehearsal-" + secrets.token_hex(12)
    start = """set -eu
    initdb -D /var/lib/postgresql/db -E UTF8 --locale=C --auth=trust >/dev/null
    exec postgres -D /var/lib/postgresql/db -h '' -k /tmp -c max_logical_replication_workers=0 -c max_worker_processes=0"""
    container = run(["docker", "run", *(["--pull=never"] if offline else []), "--rm", "-d", "--name", name, "--user", "postgres",
                     "--network", "none", "--log-driver=none", "--read-only", "--cap-drop=ALL",
                     "--security-opt=no-new-privileges", "--pids-limit=100",
                     "--tmpfs", "/var/lib/postgresql:rw,size=1g", "--tmpfs", "/tmp:rw,size=64m",
                     "--entrypoint", "sh", IMAGE, "-c", start]).decode().strip()
    if not re.fullmatch("[0-9a-f]{64}", container):
        raise ValueError("Invalid container")
    try:
        exec_cmd = ["docker", "exec", "-i", container]
        for _ in range(60):
            try:
                run(exec_cmd + ["pg_isready", "-h", "/tmp", "-d", "postgres"])
                break
            except subprocess.CalledProcessError:
                time.sleep(0.5)
        else:
            raise TimeoutError("Isolated server unavailable")
        yield exec_cmd
    finally:
        run(["docker", "rm", "-f", container])


def query(cmd, text):
    return run(cmd + ["psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-h", "/tmp", "-d", "postgres"],
               text.encode()).decode().splitlines()


def validate(cmd, manifest):
    names = sorted(manifest["tables"])
    if not REQUIRED.issubset(names):
        raise ValueError("Missing pilot tables")
    compare_inventory(cmd, manifest)


def compare_inventory(cmd, manifest):
    names = sorted(manifest["tables"])
    checks = [TABLES, CONSTRAINTS, SEQUENCES, *map(table_query, names)]
    lines = query(cmd, "BEGIN READ ONLY; " + SETTINGS + SEQUENCE_CHECK + ";\n".join(checks) + "; ROLLBACK;")
    tables, constraints, sequences, *values = map(json.loads, lines)
    if (sorted(tables) != names or sorted(constraints) != manifest["constraints"]
            or sorted(sequences) != manifest["sequences"]
            or dict(zip(names, values, strict=True)) != manifest["tables"]):
        raise ValueError("Restore mismatch")


def load_dump(cmd, dump):
    # pg_dump --schema=public includes CREATE SCHEMA on PostgreSQL 18.
    query(cmd, "DROP SCHEMA public;")
    run(cmd + ["pg_restore", "-h", "/tmp", "--dbname=postgres", "--exit-on-error",
               "--single-transaction", "--no-owner", "--no-acl", "--no-publications",
               "--no-subscriptions"], dump)


def restore(dump, manifest):
    with disposable() as cmd:
        load_dump(cmd, dump)
        validate(cmd, manifest)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("day", type=date.fromisoformat)
    parser.add_argument("digest", help="Trusted digest from the successful upload run")
    parser.add_argument("identity", type=Path)
    args = parser.parse_args()
    if not re.fullmatch("[0-9a-f]{64}", args.digest):
        raise ValueError("Missing trusted digest")
    start = time.monotonic()
    blob = verified(storage(), key(args.day), args.digest)
    data, manifest = decrypt(blob, args.identity)
    if datetime.fromisoformat(manifest["time"]).astimezone(ROME).date() != args.day:
        raise ValueError("Incorrect recovery date")
    restore(data, manifest)
    print("isolated_restore_verified", manifest["time"], len(manifest["tables"]),
          "tables", round(time.monotonic() - start, 1), "seconds", "promotion_disabled")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("rehearsal_failed", type(error).__name__, file=sys.stderr)
        sys.exit(1)
