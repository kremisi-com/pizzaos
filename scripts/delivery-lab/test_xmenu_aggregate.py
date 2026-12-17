import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from xmenu_aggregate import aggregate


class AggregateTest(unittest.TestCase):
    def setUp(self):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.archive = Path(root.name) / "old"
        self.latest = Path(root.name) / "new"
        self.archive.mkdir()
        self.latest.mkdir()
        head = [""] * 41
        head[0], head[1], head[5], head[6], head[7] = "Data ordine", "Numero ordine", "Metodo di consegna", "Costo consegna", "Totale ordine"
        head[10], head[18], head[20] = "Sconto coupon", "Stato ordine", "Data-orario confermato ritiro/consegna"
        head[35], head[39], head[40] = "Categoria", "Quantità", "Prezzo totale"
        self.head = head
        row = [""] * 35
        row[0], row[1], row[5], row[7], row[18], row[22] = "2026-03-01 19:03", "1", "Ritiro", "20,00", "Confermato", "REDACT_ME"
        self.write(self.archive, [row])
        recent = row.copy()
        recent[0], recent[5], recent[20] = "2026-03-03 17:00", "Consegna a domicilio", "2026-03-03 20:22"
        self.recent = recent
        self.write(self.latest, [recent])
        self.details = recent + ["PIZZA", "", "", "10", "2", "20"]
        self.write(self.latest, [self.details], True)

    def write(self, folder, rows, details=False):
        target = folder / ("ordini (1).csv" if details else "ordini.csv")
        with target.open("w", encoding="utf-8-sig", newline="") as stream:
            csv.writer(stream, delimiter=";").writerows([self.head if details else self.head[:35], *rows])

    def test_only_local_aggregates(self):
        result = aggregate([self.latest, self.archive], "PIZZA")
        self.assertEqual(aggregate([self.archive, self.latest], "PIZZA"), result)
        self.assertNotIn("REDACT_ME", json.dumps(result))
        self.assertEqual(result["coverage"]["orders"], 2)
        self.assertEqual(result["buckets"], [
            dict(date="2026-03-01", minute=1140, mode="pickup", orders=1, pizzas=None, estimatedTimeOrders=1),
            dict(date="2026-03-03", minute=1215, mode="delivery", orders=1, pizzas=2, estimatedTimeOrders=0),
        ])

    def test_rejects_bad_totals_and_duplicates(self):
        with self.assertRaises(ValueError):
            aggregate([self.latest, self.latest], "PIZZA")
        with self.assertRaises(ValueError):
            aggregate([self.latest], "OTHER")
        self.write(self.latest, [self.details, self.details], True)
        with self.assertRaises(ValueError):
            aggregate([self.latest], "PIZZA")

    def test_rejects_missing_details_inside_coverage(self):
        second = self.recent.copy()
        second[1] = "2"
        self.write(self.latest, [self.recent, second])
        with self.assertRaises(ValueError):
            aggregate([self.latest], "PIZZA")


if __name__ == "__main__":
    unittest.main()
