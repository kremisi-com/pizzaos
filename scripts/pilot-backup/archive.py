"""One encrypted PostgreSQL 18 archive. No plaintext on the runner filesystem."""
import hashlib
import io
import json
import os
import subprocess
import tarfile
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import certifi
from psycopg import connect
from psycopg.conninfo import conninfo_to_dict

HOST = "ep-twilight-firefly-bge9si4x.c-9.eu-central-1.aws.neon.tech"
DATABASE = "pizzaos_test"
ROME = ZoneInfo("Europe/Rome")
IMAGE = "postgres:18@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328"
REQUIRED = {"ordering_entity_resources", "ordering_entity_write_receipts", "checkout_idempotency",
            "payment_attempts", "ordering_entity_note_retention", "pizzaos_ai_requests","users", "ordering_entity_records", "ordering_entity_order_index",
            "ordering_menu_images", "pizzaos_site_images", "customer_retention",
            "order_note_holds", "ordering_storage_control", "ordering_entity_retention_clock"}


def source(url):
    options = conninfo_to_dict(url)
    if (options.get("host") != HOST or options.get("dbname") != DATABASE
            or options.get("port", "5432") != "5432"
            or not options.get("user") or not options.get("password")
            or options.keys() - {"host", "dbname", "user", "password", "port",
                                 "sslmode", "channel_binding", "connect_timeout"}):
        raise ValueError("Unexpected source")
    return dict(host=HOST, dbname=DATABASE, user=options["user"], password=options["password"],
                port=5432, sslmode="verify-full", sslrootcert=certifi.where(), connect_timeout=15)


def run(args, data=None, env=None):
    child = {k: os.environ[k] for k in ("PATH", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE",
                                         "LANG", "LOCALAPPDATA") if k in os.environ}
    if args[0] == "docker":
        endpoint = "npipe:////./pipe/docker_engine" if os.name == "nt" else "unix:///var/run/docker.sock"
        args = ["docker", "--host", endpoint, *args[1:]]
    return subprocess.run(args, input=data, capture_output=True, check=True, timeout=600,
                          env={**child, **(env or {})}).stdout


SETTINGS = """SET LOCAL TIME ZONE 'UTC'; SET LOCAL DateStyle='ISO, YMD'; SET LOCAL bytea_output='hex';"""
TABLES = "SELECT coalesce(json_agg(tablename),'[]') FROM pg_tables WHERE schemaname='public'"
CONSTRAINTS = """SELECT coalesce(json_agg(json_build_array(c.relname,k.conname,k.convalidated)),'[]')
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid WHERE c.relnamespace='public'::regnamespace"""
SEQUENCES = "SELECT coalesce(json_agg(sequencename),'[]') FROM pg_sequences WHERE schemaname='public'"


def table_query(name):
    if not name.isidentifier() or not name.isascii():
        raise ValueError("Unexpected table name")
    return f'''SELECT json_build_array(count(*), encode(sha256(convert_to(coalesce(
        string_agg(h, '' ORDER BY h COLLATE "C"), ''), 'UTF8')), 'hex'))
        FROM (SELECT encode(sha256(convert_to(row_to_json(t)::text, 'UTF8')), 'hex') h
              FROM public."{name}" t) hashes'''


def inventory(db):
    db.execute(SETTINGS)
    tables = db.execute(TABLES).fetchone()[0]
    if not REQUIRED.issubset(tables):
        raise ValueError("Incomplete schema")
    return {"tables": {name: db.execute(table_query(name)).fetchone()[0] for name in sorted(tables)},
            "constraints": sorted(db.execute(CONSTRAINTS).fetchone()[0]),
            "sequences": sorted(db.execute(SEQUENCES).fetchone()[0])}


def snapshot(db, dump):
    with db.transaction():
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        if db.info.server_version // 10000 != 18:
            raise ValueError("Unexpected server")
        ref, now = db.execute("SELECT pg_export_snapshot(), transaction_timestamp()").fetchone()
        data = dump(ref)
        if not data.startswith(b"PGDMP"):
            raise ValueError("Invalid archive")
        return data, {"format": 1, "time": now.astimezone(timezone.utc).isoformat(),
                      "sha256": hashlib.sha256(data).hexdigest(), **inventory(db)}


def encrypt(data, manifest, recipient):
    if not recipient.startswith("age1") or not recipient.isalnum():
        raise ValueError("Invalid recipient")
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as archive:
        for name, blob in (("dump", data), ("manifest.json", json.dumps(manifest).encode())):
            entry = tarfile.TarInfo(name)
            entry.size = len(blob)
            archive.addfile(entry, io.BytesIO(blob))
    return run(["age", "-r", recipient], buffer.getvalue())


def capture(url, recipient):
    options = source(url)
    env = {"PG" + key.upper(): str(value) for key, value in options.items()}
    env["PGDATABASE"] = env.pop("PGDBNAME")
    # The runner and the PostgreSQL image can have different or missing trust stores.
    # Only public trust roots cross the filesystem boundary, never the recovery key.
    env["PGSSLROOTCERT"] = "/pizzaos-ca.pem"
    command = ["docker", "run", "--rm", "--log-driver=none", "--mount",
               f"type=bind,src={options['sslrootcert']},dst=/pizzaos-ca.pem,readonly"]
    for key in env:
        command.extend(["--env", key])
    command.extend([IMAGE,
                    "pg_dump", "--format=custom", "--no-owner", "--no-acl", "--no-password",
                    "--schema=public", "--lock-wait-timeout=10s"])
    with connect(**options) as db:
        data, manifest = snapshot(db, lambda ref: run([*command, "--snapshot", ref], env=env))
    return encrypt(data, manifest, recipient), datetime.fromisoformat(manifest["time"])
