"""Only numeric, operational inputs cross the import boundary."""

import csv
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from math import ceil, cos, isfinite, sin, tau
from random import Random

from planner import Order


@dataclass(frozen=True)
class Record:
    received: datetime
    service: datetime | None
    pizzas: int
    distance: float | None
    requested: datetime | None


def read(path, size):
    with open(path, encoding="utf-8-sig", newline="") as stream:
        rows = [
            [
                (v[2:-1] if v.startswith('="') and v.endswith('"') else v).strip()
                for v in row
            ]
            for row in csv.reader(stream, delimiter=";", strict=True)
        ]
    if len(rows) < 2 or any(len(row) != size for row in rows):
        raise ValueError("CSV incompleto")
    return rows[0], rows[1:]


def number(value):
    return Decimal((value or "0").replace(",", "."))


def load(orders, details, category):
    head, rows = read(orders, 35)
    full, lines = read(details, 41)
    if head != full[:35] or [
        full[i] for i in (0, 1, 5, 6, 7, 10, 18, 19, 20, 31, 35, 38, 39, 40)
    ] != [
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
    ]:
        raise ValueError("Schema inatteso")
    grouped = defaultdict(list)
    for line in lines:
        if (
            not line[39].isdigit()
            or int(line[39]) <= 0
            or not line[38]
            or not line[40]
            or (number(line[38]) * int(line[39]) != number(line[40]))
        ):
            raise ValueError("Riga incoerente")
        grouped[tuple(line[:35])].append(line)
    if len({(datetime.fromisoformat(r[0]).date(), r[1]) for r in rows}) != len(
        rows
    ) or set(map(tuple, rows)) != set(grouped):
        raise ValueError("Chiavi non univoche o dettagli discordanti")
    records = []
    for r in rows:
        items = grouped[tuple(r)]
        if (
            not r[1]
            or r[18] != "Confermato"
            or not r[7]
            or sum(number(v[40]) for v in items) + number(r[6]) - number(r[10])
            != number(r[7])
        ):
            raise ValueError("Stato o totale inatteso")
        count = sum(int(v[39]) for v in items if v[35] == category)
        received = datetime.fromisoformat(r[0])
        service = datetime.fromisoformat(r[20]) if r[20] else None
        requested = datetime.fromisoformat(r[19]) if r[19] else None
        delivery = r[5] == "Consegna a domicilio"
        km = float(number(r[31])) if delivery else None
        if (
            count < 1
            or (not delivery and r[5] != "Ritiro in sede")
            or (delivery and (not service or not r[31] or not isfinite(km) or km < 0))
            or bool(requested) != bool(service)
            or received.tzinfo
            or (
                service
                and (service < received or service.second or service.microsecond)
            )
        ):
            raise ValueError("Ordine non supportato")
        records.append(Record(received, service, count, km, requested))
    return sorted(records, key=lambda x: x.received)


def days(records, seed, width=15, impute=False):
    rng = Random(seed)
    by_day = defaultdict(list)
    for index, row in enumerate(records, 1):
        if not row.service and not impute:
            continue
        service = row.service or (row.received + timedelta(minutes=20))
        day = (
            service + timedelta(minutes=bool(service.second or service.microsecond))
        ).date()
        start = datetime.combine(day, datetime.min.time())
        arrival = ceil((row.received - start).total_seconds() / 60)
        due = ceil((service - start).total_seconds() / 60)
        point = None
        if row.distance is not None:
            angle = rng.random() * tau
            point = (row.distance * cos(angle), row.distance * sin(angle))
        window = min(width if point else 15, 1440 - due)
        by_day[day.isoformat()].append(
            Order(index, arrival, due, row.pizzas, point, window)
        )
    return dict(sorted(by_day.items()))
