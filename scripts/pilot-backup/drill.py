"""Offline T017 drill. No inputs, production data, provider calls or promotion."""
from collections import Counter
from datetime import datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
from time import monotonic_ns

import archive
from rehearse import compare_inventory, decrypt, disposable, load_dump, query

POINT = "2027-01-01T11:45:00+00:00"
FAULT = "2027-01-01T12:00:00+00:00"
TABLES = ["customers", "menu_images", "notes", "orders", "receipts", "site_images"]

# Independent source-side events after the snapshot, including the last minute.
EVENTS = """
UPDATE notes SET held=true WHERE order_id=52;
UPDATE customers SET consent=false,session_active=false,notify=false WHERE id=2;
DELETE FROM customers WHERE id=1;
INSERT INTO customers(email,consent,session_active,notify) VALUES ('same@example.invalid',false,false,false);
UPDATE notes SET body=NULL WHERE order_id BETWEEN 1 AND 51;
INSERT INTO orders VALUES (15001,1,1,1000,'paid');
INSERT INTO receipts VALUES (15001,15001,1,15001,600,'EUR','paid','k15001'),
                            (15002,15001,2,15002,400,'EUR','paid','k15002');
"""

# Only for this disposable fixture. Never replay a payment or send a notification.
RESOLVE = """
BEGIN;
UPDATE notes SET held=true WHERE order_id=52;
UPDATE customers SET consent=false,session_active=false,notify=false WHERE id IN (1,2);
DELETE FROM customers WHERE id=1;
INSERT INTO customers(email,consent,session_active,notify) VALUES ('same@example.invalid',false,false,false);
INSERT INTO orders VALUES (15001,1,1,1000,'paid');
INSERT INTO receipts VALUES (15001,15001,1,15001,600,'EUR','paid','k15001'),
                            (15002,15001,2,15002,400,'EUR','paid','k15002');
"""

PURGE = """
DO $$ DECLARE batches int := 0;
BEGIN
  LOOP
    UPDATE notes SET body=NULL WHERE order_id IN (
      SELECT order_id FROM notes WHERE body IS NOT NULL AND NOT held
        AND closed_at + interval '168 hours' <= timestamptz '2027-01-01 12:00Z'
      ORDER BY order_id LIMIT 50);
    EXIT WHEN NOT FOUND;
    batches := batches+1;
    IF batches > 2 THEN RAISE EXCEPTION 'Unexpected backlog'; END IF;
  END LOOP;
  IF batches <> expected_batches OR (SELECT count(*) FROM notes WHERE body IS NULL) <> 51
    OR EXISTS (SELECT FROM customers WHERE id=1 OR consent OR session_active OR notify)
    OR NOT EXISTS (SELECT FROM customers WHERE id=3 AND email='same@example.invalid')
    OR NOT EXISTS (SELECT FROM notes WHERE held AND body IS NOT NULL AND order_id=52)
    OR EXISTS (SELECT FROM orders o LEFT JOIN receipts r ON r.order_id=o.id
               GROUP BY o.id HAVING sum(r.cents) IS DISTINCT FROM o.total)
  THEN RAISE EXCEPTION 'Quarantine'; END IF;
END $$;
"""
RESOLVE += PURGE.replace("expected_batches", "2") + "COMMIT;"
RECHECK = PURGE.replace("expected_batches", "0")

READ_LEDGER = """
SELECT json_build_array(o.store,o.id,o.total,o.state,r.operation,r.share,r.payer,
                        r.cents,r.currency,r.status,r.idem)
FROM orders o FULL JOIN receipts r ON r.order_id=o.id;
"""


def expected_ledger():
    # Simulated independent, closed provider report. Never derived from the dump.
    rows = [(i % 2, i, 1000, "paid", i, 1, i, 1000, "EUR", "paid", f"k{i}")
            for i in range(1, 15001)]
    return rows + [(1, 15001, 1000, "paid", 15001, 1, 15001, 600, "EUR", "paid", "k15001"),
                   (1, 15001, 1000, "paid", 15002, 2, 15002, 400, "EUR", "paid", "k15002")]


def differences(actual, report):
    expected = Counter(report)
    if expected != Counter(expected_ledger()):
        raise ValueError("Incomplete or uncertain evidence")
    observed = Counter(actual)
    return (expected - observed).total(), (observed - expected).total()


def reconcile(cmd, report):
    return differences([tuple(json.loads(line)) for line in query(cmd, READ_LEDGER)], report)


def check_window(point, fault, elapsed_ns):
    start, end = map(datetime.fromisoformat, (point, fault))
    if (start.utcoffset() is None or end.utcoffset() is None
            or not timedelta() <= end - start <= timedelta(minutes=15)):
        raise ValueError("Invalid recovery point")
    if type(elapsed_ns) is not int or not 0 <= elapsed_ns <= 7200 * 10**9:
        raise ValueError("Invalid recovery time")
    return (end - start).total_seconds()


DEFINITIONS = """SELECT json_build_array(
    pg_get_serial_sequence('public.customers','id'),
    (SELECT json_build_array(last_value,is_called) FROM customers_id_seq),
    (SELECT json_build_array(increment_by,cycle) FROM pg_sequences
     WHERE schemaname='public' AND sequencename='customers_id_seq'),
    json_agg(json_build_array(c.relname,k.conname,pg_get_constraintdef(k.oid))
    ORDER BY c.relname,k.conname)) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
    WHERE c.relnamespace='public'::regnamespace"""


def verify(cmd, manifest):
    compare_inventory(cmd, manifest)
    if json.loads(query(cmd, DEFINITIONS)[0]) != manifest["definitions"]:
        raise ValueError("Constraint or sequence mismatch")


def inventory(cmd):
    checks = [DEFINITIONS, archive.CONSTRAINTS, archive.SEQUENCES, *map(archive.table_query, TABLES)]
    result = query(cmd, "BEGIN READ ONLY; " + archive.SETTINGS + ";\n".join(checks) + "; ROLLBACK;")
    definitions, constraints, sequences, *values = map(json.loads, result)
    return dict(definitions=definitions, tables=dict(zip(TABLES, values, strict=True)), constraints=sorted(constraints),
                sequences=sorted(sequences))


def seed(cmd):
    query(cmd, Path(__file__).with_name("drill.sql").read_text(encoding="utf-8"))


def prepare(cmd, identity):
    archive.run(["age-keygen", "-o", str(identity)])
    recipient = archive.run(["age-keygen", "-y", str(identity)]).decode().strip()
    seed(cmd)
    dump = archive.run(cmd + ["pg_dump", "-h", "/tmp", "-d", "postgres", "--schema=public",
                              "--format=custom", "--no-owner", "--no-acl"])
    manifest = dict(format=1, time=POINT, sha256=sha256(dump).hexdigest(), **inventory(cmd))
    blob = archive.encrypt(dump, manifest, recipient)
    digest = sha256(blob).digest()
    query(cmd, EVENTS)
    # EOF rolls back the unfinished change. Keep the final reference outside PostgreSQL.
    query(cmd, "BEGIN; UPDATE orders SET total=1 WHERE id=1;")
    return blob, digest, inventory(cmd)


ACCESS = """
    SELECT EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
      AND relkind IN ('r','p') AND has_any_column_privilege(oid,'SELECT'));
"""


def smoke(cmd):
    # Recreate restricted projections only after reconciliation. No network listener.
    rows = query(cmd, f"""
        GRANT USAGE ON SCHEMA public TO drill_customer, drill_operator;
        CREATE VIEW own_receipt AS SELECT order_id,cents FROM receipts WHERE payer=15002;
        CREATE VIEW store_orders AS SELECT id,store,total FROM orders WHERE store=1;
        GRANT SELECT ON own_receipt TO drill_customer;
        GRANT SELECT ON store_orders TO drill_operator;
        SET ROLE drill_customer;
        SELECT order_id,cents FROM own_receipt;
        {ACCESS}
        SELECT has_any_column_privilege('store_orders','SELECT');
        RESET ROLE;
        SET ROLE drill_operator;
        SELECT count(*), count(*) FILTER (WHERE store<>1) FROM store_orders;
        SELECT total FROM store_orders WHERE id=15001;
        {ACCESS}
        SELECT has_any_column_privilege('own_receipt','SELECT');
    """)
    if rows != ["15001|400", "f", "f", "7501|0", "1000", "f", "f"]:
        raise ValueError("Restricted read failed")


def recover_copy(blob, digest):
    # Simulate one truncated read. Only a fresh read matching the earlier digest is usable.
    for attempt, data in enumerate((blob[:-1], blob), start=1):
        if sha256(data).digest() == digest:
            return data, attempt
    raise ValueError("Unexpected archive")


def drill():
    with tempfile.TemporaryDirectory() as directory:
        identity = Path(directory) / "key"
        with disposable(offline=True) as source:
            blob, digest, final = prepare(source, identity)
            report = expected_ledger()
            start = monotonic_ns()  # Loss of the source, including time to tear it down.
        blob, attempts = recover_copy(blob, digest)
        retry_elapsed = monotonic_ns() - start
        check_window(POINT, FAULT, retry_elapsed)
        dump, manifest = decrypt(blob, identity)
        with disposable(offline=True) as target:
            load_dump(target, dump)
            verify(target, manifest)
            restored = monotonic_ns()
            missing, extra = reconcile(target, report)
            if (missing, extra) != (2, 0):
                raise ValueError("Unexpected initial discrepancies")
            query(target, RESOLVE)
            query(target, RECHECK)
            verify(target, final)
            unresolved = sum(reconcile(target, report))
            if unresolved:
                raise ValueError("Unresolved discrepancies")
            reconciled = monotonic_ns()
            check_window(manifest["time"], FAULT, reconciled - start)
            query(target, "CREATE ROLE drill_customer; CREATE ROLE drill_operator;")
            smoke(target)
            elapsed = monotonic_ns() - start
            age = check_window(manifest["time"], FAULT, elapsed)
            return dict(mode="synthetic_only", promotion=False, read_attempts=attempts,
                        read_ms=retry_elapsed / 1e6, snapshot=manifest["time"],
                        fault=FAULT, snapshot_age_seconds=age, lost_fixture_rows=0,
                        orders=final["tables"]["orders"][0], receipts=len(report),
                        images=sum(final["tables"][t][0] for t in ("menu_images", "site_images")),
                        missing_shares_before=missing, unresolved=unresolved, restore_ms=(restored - start) / 1e6,
                        reconciled_ms=(reconciled - start) / 1e6, simulated_reopening_ms=elapsed / 1e6)


if __name__ == "__main__":
    try:
        print(json.dumps(drill()))
    except Exception as error:
        print("quarantine", type(error).__name__, file=sys.stderr)
        sys.exit(1)
