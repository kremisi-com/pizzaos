"""Local-only benchmark and self-contained report."""

import argparse
import json
import os
import tempfile
from collections import Counter
from pathlib import Path
from statistics import median

from planner import Config, replay
from sample import days, load

HERE = Path(__file__).resolve().parent
SCENARIOS = [
    ("Singoli · 15 min", "single", 15, False),
    ("Coppie · 15 min", "pair", 15, False),
    ("Coppie · 30 min", "pair", 30, False),
    ("Flessibile · 60 min", "pair", 60, False),
    ("Proposta · 30 min", "suggest", 30, False),
    ("Ritiri +20 · 15 min", "pair", 15, True),
]


def encode(t):
    return {
        "ids": [o.id for o in t.orders],
        "load": sum(o.pizzas for o in t.orders),
        "batches": t.batches,
        "depart": t.depart,
        "visits": t.visits,
        "end": t.end,
        "rider": t.rider,
        "km": round(t.km, 3),
        "start": t.start,
        "points": [o.point for o in t.orders],
        "due": [o.due for o in t.orders],
    }


def simulate(orders, cfg, mode):
    trips, missed, events = replay(orders, cfg, mode)
    routes = [t for t in trips if t.rider >= 0]
    accepted = {o.id for t in trips for o in t.orders}
    ages = [t.visits[-1] - min(a for a, _ in t.batches) - cfg.cycle for t in trips]
    actual = {o.id: o.due for t in trips for o in t.orders}
    summary = {
        "n": len(orders),
        "served": len(accepted),
        "home": sum(len(t.orders) for t in routes),
        "pizzas": sum(o.pizzas for o in orders if o.id in accepted),
        "tours": len(routes),
        "pairs": sum(len(t.orders) == 2 for t in routes),
        "km": round(sum(t.km for t in routes), 3),
        "minutes": sum(t.end - t.depart for t in routes),
        "changes": sum(actual.get(o.id, o.due) != o.due for o in orders),
        "age": max(ages, default=0),
    }
    catalog = {}
    frames = []
    for minute, item, plan in events:
        frames.append(
            [minute, item, [catalog.setdefault(t, len(catalog)) for t in plan]]
        )
    return {
        "summary": summary,
        "missed": missed,
        "frames": frames,
        "plans": [encode(t) for t in catalog],
        "orders": [
            [o.id, o.received, o.due, o.pizzas, o.point, o.width] for o in orders
        ],
    }


def slot_audit(orders, limit):
    """Audit the workload admitted by a pure quota on a common 15-minute grid."""
    used = Counter()
    accepted = []
    for o in orders:
        if used[o.due // 15] < limit:
            accepted.append(o)
            used[o.due // 15] += 1
    return accepted


def benchmark(records, cfg, seeds, limit=5):
    runs = []
    for label, mode, width, impute in SCENARIOS:
        trials = []
        for seed in seeds:
            trial = {}
            for day, orders in days(records, seed, width, impute).items():
                trial[day] = simulate(orders, cfg, mode)
                if mode == "single":
                    admitted = slot_audit(orders, limit)
                    missed = replay(admitted, cfg, "single")[1]
                    trial[day]["audit"] = [len(orders), len(admitted), len(missed)]
            trials.append(trial)
        runs.append({"label": label, "trials": trials})
    return runs


def aggregates(runs):
    for run in runs:
        totals = []
        for trial in run["trials"]:
            total = Counter()
            for day in trial.values():
                total.update(day["summary"])
            totals.append(total)
        print(
            run["label"],
            {
                key: round(median(t[key] for t in totals), 2)
                for key in (
                    "n",
                    "served",
                    "home",
                    "pizzas",
                    "tours",
                    "pairs",
                    "km",
                    "minutes",
                    "changes",
                )
            },
            "range",
            min(t["served"] for t in totals),
            max(t["served"] for t in totals),
        )


def publish(path, html):
    path = path.parent.resolve(strict=True) / path.name
    if path.suffix.lower() != ".html" or any(
        (p / ".git").exists() for p in path.parents
    ):
        raise ValueError("Scegli un file HTML esterno al repository")
    with tempfile.NamedTemporaryFile(
        dir=path.parent, delete=False, mode="w", encoding="utf8"
    ) as f:
        temp = Path(f.name)
        try:
            f.write(html)
            f.close()
            os.link(temp, path)
        finally:
            f.close()
            temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("orders", type=Path)
    parser.add_argument("lines", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--category", default="CREA LA TUA PIZZA")
    for key, default in {
        "oven": 6,
        "cycle": 5,
        "bag": 8,
        "riders": 2,
        "speed": 18,
        "stop": 3,
        "age": 25,
        "prep": 5,
        "seeds": 5,
    }.items():
        parser.add_argument("--" + key, type=int, default=default)
    parser.add_argument(
        "--shift", nargs=2, type=int, action="append", metavar=("START", "END")
    )
    parser.add_argument("--limit", type=int, default=5)
    args = parser.parse_args()
    if args.riders < 0 or args.seeds < 1 or args.limit < 1:
        parser.error("Parametri non validi")
    cfg = Config(
        args.oven,
        args.cycle,
        args.bag,
        tuple(map(tuple, args.shift)) if args.shift else ((0, 1440),) * args.riders,
        args.speed,
        args.stop,
        args.age,
        args.prep,
    )
    records = load(args.orders, args.lines, args.category)
    if not any(r.service for r in records):
        parser.error("Nessun orario disponibile")
    runs = benchmark(records, cfg, range(1, args.seeds + 1), args.limit)
    aggregates(runs)
    data = {
        "runs": runs,
        "cfg": vars(cfg),
        "limit": args.limit,
        "count": len(records),
        "pizzas": sum(r.pizzas for r in records),
        "missing": sum(r.service is None for r in records),
    }
    payload = json.dumps(data, separators=(",", ":"), allow_nan=False).replace(
        "<", r"\u003c"
    )
    template = (HERE / "dashboard.html").read_text(encoding="utf8")
    marker = "/*DATA*/ null"
    if template.count(marker) != 1:
        raise ValueError("Modello dashboard non valido")
    publish(args.output, template.replace(marker, payload))


if __name__ == "__main__":
    main()
