"""Local XMenu ingestion. Only validated quarter-hour counts cross this boundary."""

import argparse
import csv
from collections import defaultdict
from datetime import datetime
import json
from pathlib import Path
import sys

from sample import number, read


def aggregate(folders, category):
    orders, items = {}, defaultdict(list)
    columns = None
    for folder in folders:
        head, rows = read(folder / "ordini.csv", 35)
        if [head[i] for i in (0, 1, 5, 6, 7, 10, 18, 20)] != [
            "Data ordine", "Numero ordine", "Metodo di consegna", "Costo consegna",
            "Totale ordine", "Sconto coupon", "Stato ordine", "Data-orario confermato ritiro/consegna",
        ] or (columns and head != columns):
            raise ValueError("Schema ordini inatteso")
        columns = head
        for row in rows:
            key = datetime.fromisoformat(row[0]).date(), row[1]
            if not row[1] or key in orders:
                raise ValueError("Chiavi non univoche")
            orders[key] = tuple(row)
        path = folder / "ordini (1).csv"
        if path.exists():
            detail, lines = read(path, 41)
            if detail[:35] != head or [detail[i] for i in (35, 39, 40)] != [
                "Categoria", "Quantità", "Prezzo totale",
            ]:
                raise ValueError("Schema dettagli inatteso")
            for line in lines:
                if not line[39].isdigit() or int(line[39]) <= 0 or not line[40]:
                    raise ValueError("Quantità o importo errato")
                items[tuple(line[:35])].append(line)

    if set(items).difference(orders.values()):
        raise ValueError("Dettagli senza ordine")
    detail_days = {day for (day, _), row in orders.items() if row in items}
    detail_from = min(detail_days) if detail_days else None
    detail_through = max(detail_days) if detail_days else None
    if items and not any(line[35] == category for lines in items.values() for line in lines):
        raise ValueError("Categoria non riconosciuta")
    buckets = {}
    days = set()
    for (day, _), row in orders.items():
        days.add(day)
        lines = items.get(row)
        if lines:
            if not row[7] or sum(number(line[40]) for line in lines) + number(row[6]) - number(row[10]) != number(row[7]):
                raise ValueError("Totale non riconciliato")
        elif detail_days and detail_from <= day <= detail_through:
            raise ValueError("Dettagli parziali")
        if row[18] != "Confermato":
            continue
        service = datetime.fromisoformat(row[20] or row[0])
        if service.tzinfo is not None:
            raise ValueError("Usare orari locali della sede")
        mode = "delivery" if row[5] == "Consegna a domicilio" else "pickup"
        key = service.date().isoformat(), (service.hour * 60 + service.minute) // 15 * 15, mode
        sample = buckets.setdefault(key, dict(date=key[0], minute=key[1], mode=mode,
                                               orders=0, pizzas=0, estimatedTimeOrders=0))
        sample["orders"] += 1
        sample["estimatedTimeOrders"] += int(not row[20])
        if not lines:
            sample["pizzas"] = None
        elif sample["pizzas"] is not None:
            sample["pizzas"] += sum(int(line[39]) for line in lines if line[35] == category)
    if not buckets:
        raise ValueError("Nessuna osservazione")
    return {
        "version": 1, "source": "xmenu",
        "coverage": {
            "from": min(days).isoformat(), "through": max(days).isoformat(), "orders": len(orders),
            "detailFrom": min(detail_days).isoformat() if detail_days else None,
            "detailThrough": max(detail_days).isoformat() if detail_days else None,
        },
        "buckets": [buckets[key] for key in sorted(buckets)],
    }


def main():
    parser = argparse.ArgumentParser(description="Prepara conteggi XMenu locali per il warehouse")
    parser.add_argument("--category", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("folders", type=Path, nargs="+")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    paths = [args.output, *args.folders]
    for folder in args.folders:
        paths.extend([folder / "ordini.csv", folder / "ordini (1).csv"])
    if any(path.resolve().is_relative_to(root) or path.resolve().as_posix().startswith("//") for path in paths):
        raise ValueError("Usare percorsi privati locali esterni al repository")
    result = aggregate(args.folders, args.category)
    with args.output.open("x", encoding="utf-8") as stream:
        json.dump(result, stream, sort_keys=True)
    print("Aggregati pronti:", len(result["buckets"]), "fasce")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, ArithmeticError, csv.Error):
        sys.exit("Importazione interrotta. Verifica schema, categoria, copertura, duplicati e destinazione.")
