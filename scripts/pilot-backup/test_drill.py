import unittest
from unittest.mock import patch

import drill
from rehearse import disposable, query


class Recovery(unittest.TestCase):
    def test_inclusive_limits_and_no_rounding(self):
        limit = 7200 * 10**9
        self.assertEqual(drill.check_window(drill.POINT, drill.FAULT, limit), 900)
        for point, elapsed in [
            ("2027-01-01T11:44:59.999Z", limit),
            ("2027-01-01T12:00:00.001Z", 1),
            ("2027-01-01T11:59:00", 1),
            ("", 1), (drill.POINT, limit + 1), (drill.POINT, -1),
        ]:
            with self.subTest(point=point, elapsed=elapsed), self.assertRaises(ValueError):
                drill.check_window(point, drill.FAULT, elapsed)

    def test_bidirectional_and_incomplete_provider(self):
        rows = drill.expected_ledger()
        self.assertEqual(drill.differences(rows[:-1], rows), (1, 0))
        self.assertEqual(drill.differences(rows + rows[:1], rows), (0, 1))
        for bad in (rows[:-1], [], rows + rows[:1]):
            with self.assertRaises(ValueError):
                drill.differences(bad, bad)
        # One field wrong, including status, currency, payer, share, tenant or key.
        for index, value in enumerate([0, 4, 999, "pending", 1, 1, 1, 500, "USD", "refund_unknown", "k1"]):
            changed = list(rows[-1])
            changed[index] = value
            bad = rows[:-1] + [tuple(changed)]
            with self.subTest(index=index):
                self.assertEqual(drill.differences(bad, rows), (1, 1))
                with self.assertRaises(ValueError):
                    drill.differences(rows, bad)
        swap = [r[:7] + (1000-r[7],) + r[8:] for r in rows[-2:]]
        self.assertEqual(drill.differences(rows[:-2] + swap, rows), (2, 2))

    def test_offline_recovery(self):
        result = drill.drill()
        self.assertFalse(result["promotion"])
        self.assertEqual(result["read_attempts"], 2)
        self.assertLessEqual(result["read_ms"], result["restore_ms"])
        self.assertEqual(result["images"], 1100)
        self.assertEqual(result["orders"], 15001)
        self.assertEqual(result["receipts"], 15002)
        self.assertEqual(result["unresolved"], 0)
        self.assertLessEqual(result["restore_ms"], result["reconciled_ms"])
        self.assertLessEqual(result["reconciled_ms"], result["simulated_reopening_ms"])

    def test_unreconciled_failure_never_smokes(self):
        # A stale consent escaping the transaction must still fail the independent check.
        with patch.object(drill, "RECHECK", drill.RECHECK + "UPDATE customers SET consent=true WHERE id=2;"), \
                patch.object(drill, "smoke") as smoke:
            with self.assertRaisesRegex(ValueError, "mismatch"):
                drill.drill()
            smoke.assert_not_called()

    def test_retry_cannot_restart_deadline(self):
        blob = b"synthetic"
        digest = drill.sha256(blob).digest()
        with patch.object(drill, "disposable"), \
                patch.object(drill, "prepare", return_value=(blob, digest, {})), \
                patch.object(drill, "monotonic_ns", side_effect=[0, 7200 * 10**9 + 1]), \
                patch.object(drill, "decrypt") as decrypt:
            with self.assertRaisesRegex(ValueError, "recovery time"):
                drill.drill()
            decrypt.assert_not_called()
        with self.assertRaisesRegex(ValueError, "archive"):
            drill.recover_copy(blob, b"wrong")

    def test_unrestricted_access(self):
        with disposable(offline=True) as cmd:
            drill.seed(cmd)
            query(cmd, drill.EVENTS + """
                CREATE ROLE drill_customer; CREATE ROLE drill_operator;
                GRANT SELECT ON receipts TO drill_customer;
            """)
            with self.assertRaisesRegex(ValueError, "Restricted"):
                drill.smoke(cmd)
            query(cmd, """
                DROP VIEW own_receipt, store_orders;
                REVOKE SELECT ON receipts FROM drill_customer;
                GRANT SELECT ON orders TO drill_operator;
            """)
            with self.assertRaisesRegex(ValueError, "Restricted"):
                drill.smoke(cmd)

    def test_byte_and_constraint_drift(self):
        with disposable(offline=True) as cmd:
            drill.seed(cmd)
            before = drill.inventory(cmd)
            query(cmd, "UPDATE site_images SET image=set_byte(image,0,get_byte(image,0)#1) WHERE id=1;")
            with self.assertRaisesRegex(ValueError, "mismatch"):
                drill.verify(cmd, before)
            after = drill.inventory(cmd)
            query(cmd, """ALTER TABLE receipts DROP CONSTRAINT receipts_order_id_fkey;
                ALTER TABLE receipts ADD CONSTRAINT receipts_order_id_fkey
                FOREIGN KEY (order_id) REFERENCES orders ON DELETE CASCADE;""")
            with self.assertRaisesRegex(ValueError, "mismatch"):
                drill.verify(cmd, after)
            after = drill.inventory(cmd)
            query(cmd, "ALTER SEQUENCE customers_id_seq OWNED BY NONE; SELECT setval('customers_id_seq',1,false);")
            with self.assertRaisesRegex(ValueError, "mismatch"):
                drill.verify(cmd, after)
