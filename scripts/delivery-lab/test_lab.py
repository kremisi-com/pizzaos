import csv
import tempfile
import unittest
from collections import Counter
from datetime import datetime
from pathlib import Path
from random import Random

from planner import Config, Order, insert, replay, suggest
from report import publish, simulate, slot_audit
from sample import Record, days, load


class Lab(unittest.TestCase):
    def test_quota_and_midnight(self):
        quota = slot_audit(
            [Order(1, 0, 60, 7), Order(2, 1, 65, 1), Order(3, 2, 75, 1)], 1
        )
        self.assertEqual([o.id for o in quota], [1, 3])
        rows = [Record(datetime(2026, 1, 1, 23, 39, 1), None, 2, None, None)]
        (order,) = days(rows, 1, impute=True)["2026-01-02"]
        self.assertEqual((order.received, order.due), (-20, 0))
        self.assertEqual(replay([order], Config(), "pair")[1], [1])

    def test_canonical_output(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as tmp:
            internal = Path(tmp) / "repo" / "scripts"
            internal.mkdir(parents=True)
            (internal.parent / ".git").touch()
            with (
                patch.object(Path, "resolve", return_value=internal),
                self.assertRaises(ValueError),
            ):
                publish(Path(tmp) / "external.html", "private")
            self.assertFalse((Path(tmp) / "external.html").exists())

    def test_batch_and_first_pizza(self):
        order = Order(1, 0, 60, 7)
        self.assertIsNone(insert(order, [], Config(oven=6, age=4)))
        (trip,) = insert(order, [], Config(oven=6, age=5))
        self.assertEqual(trip.batches, ((55, 6), (50, 1)))
        self.assertIsNone(insert(Order(2, 45, 60, 6), [trip], Config()))

    def test_bag_shift_return_and_pickup(self):
        order = Order(1, 0, 60, 7, (3, 0))
        for cfg in [Config(bag=6), Config(shifts=()), Config(shifts=((20, 72),))]:
            self.assertIsNone(insert(order, [], cfg))
        self.assertTrue(insert(Order(2, 20, 60, 1), [], Config(shifts=())))

    def test_suggest_prefers_nearby_later_route(self):
        cfg = Config()
        plan = insert(Order(1, 0, 125, 1, (2, 0)), [], cfg)
        options = suggest(
            Order(2, 10, 60, 1, (2.1, 0)), [(60, 15), (120, 15)], plan, cfg
        )
        self.assertEqual([o[1] for o in options], [120, 60])
        self.assertEqual(len(plan[0].orders), 1)
        self.assertEqual(len(options[0][3]), 1)

    def test_freeze_and_future(self):
        cfg = Config()
        first = Order(1, 0, 120, 1, (2, 0))
        (trip,) = insert(first, [], cfg)
        second = Order(2, trip.start, 124, 1, (2, 0))
        plan, _, frames = replay([first, second], cfg, "pair")
        self.assertIn(trip, plan)
        self.assertEqual(frames[:1], replay([first], cfg, "pair")[2])
        with self.assertRaises(ValueError):
            replay([second, first], cfg, "pair")

    def test_stress_prefix_invariants(self):
        rng = Random(23)
        cfg = Config(oven=4, shifts=((30, 240), (100, 320)))
        orders = [
            Order(
                i,
                2 * i,
                rng.randint(130, 300),
                rng.randint(1, 9),
                (rng.random() * 4, rng.random()) if i % 4 else None,
            )
            for i in range(60)
        ]
        for mode in ("single", "pair", "suggest"):
            trips, missed, events = replay(orders, cfg, mode)
            self.assertEqual(events[:24], replay(orders[:24], cfg, mode)[2])
            self.assertCountEqual(
                [o.id for t in trips for o in t.orders] + missed, range(60)
            )
            for _, _, plan in events:
                used = Counter()
                for t in plan:
                    self.assertGreaterEqual(t.start, max(o.received for o in t.orders))
                    for a, n in t.batches:
                        used[a] += n
                        self.assertLessEqual(used[a], cfg.oven)
                        self.assertLessEqual(a + cfg.cycle, t.depart)
                        self.assertLessEqual(t.visits[-1] - a - cfg.cycle, cfg.age)
                    self.assertEqual(
                        sum(n for a, n in t.batches), sum(o.pizzas for o in t.orders)
                    )
                    for o, v in zip(t.orders, t.visits, strict=True):
                        self.assertTrue(o.due <= v < o.due + o.width)
                    if t.rider >= 0:
                        self.assertLessEqual(sum(o.pizzas for o in t.orders), cfg.bag)
                        a, b = cfg.shifts[t.rider]
                        self.assertTrue(a <= t.depart < t.end <= b)
                        for u in plan:
                            if u is not t and u.rider == t.rider:
                                self.assertTrue(u.end <= t.depart or t.end <= u.depart)

    def test_overnight_and_missing(self):
        start = datetime(2026, 1, 1, 18, 0, 1)
        due = datetime(2026, 1, 2, 18)
        rows = [Record(start, due, 1, 2, due), Record(start, None, 1, None, None)]
        result = days(rows, 1)
        self.assertEqual(list(result), ["2026-01-02"])
        self.assertLess(result["2026-01-02"][0].received, 0)
        self.assertEqual(days(rows, 1, impute=True)["2026-01-01"][0].due, 1101)

    def test_csv_and_publication(self):
        header = [""] * 41
        names = [
            "Data ordine",
            "Numero ordine",
            "Metodo di consegna",
            "Costo consegna",
            "Totale ordine",
            "Sconto coupon",
            "Stato ordine",
            "Data-orario ritiro/consegna",
            "Data-orario confermato ritiro/consegna",
            "Distanza (km)",
            "Categoria",
            "Prezzo unitario",
            "Quantità",
            "Prezzo totale",
        ]
        for i, k in zip(
            [0, 1, 5, 6, 7, 10, 18, 19, 20, 31, 35, 38, 39, 40], names, strict=True
        ):
            header[i] = k
        row = [""] * 41
        row[:3] = ["2026-01-01 18:00:00", "1", "PRIVATE"]
        row[5], row[7], row[18] = "Ritiro in sede", "12", "Confermato"
        row[19] = row[20] = "2026-01-01 19:00:00"
        row[35:] = ["pizza", "", "", "6", "1", "6"]
        with tempfile.TemporaryDirectory() as tmp:
            a, b, c = [Path(tmp) / name for name in ("a.csv", "b.csv", "c.html")]
            for path, rows in [(a, [header[:35], row[:35]]), (b, [header, row, row])]:
                with path.open("w", newline="", encoding="utf8") as stream:
                    csv.writer(stream, delimiter=";").writerows(rows)
            records = load(a, b, "pizza")
            self.assertEqual(records[0].pizzas, 2)
            result = simulate(days(records, 1)["2026-01-01"], Config(), "pair")
            self.assertNotIn("PRIVATE", str(result))
            publish(c, "ok")
            with self.assertRaises(FileExistsError):
                publish(c, "bad")
            self.assertEqual(c.read_text(), "ok")
            row[0] = "20260101T180000"
            with b.open("a", newline="", encoding="utf8") as stream:
                csv.writer(stream, delimiter=";").writerows([row, row])
            with a.open("a", newline="", encoding="utf8") as stream:
                csv.writer(stream, delimiter=";").writerow(row[:35])
            with self.assertRaises(ValueError):
                load(a, b, "pizza")


if __name__ == "__main__":
    unittest.main()
