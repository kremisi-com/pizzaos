"""Deterministic offline planning. Integer minutes, half-open resource intervals."""

from collections import Counter
from dataclasses import dataclass, replace
from math import ceil, dist


@dataclass(frozen=True)
class Order:
    id: int
    received: int  # rounded up
    due: int
    pizzas: int
    point: tuple[float, float] | None = None
    width: int = 15


@dataclass(frozen=True)
class Config:
    oven: int = 6
    cycle: int = 5
    bag: int = 8
    shifts: tuple[tuple[int, int], ...] = ((0, 1440), (0, 1440))
    speed: int = 18
    stop: int = 3
    age: int = 25
    prep: int = 5

    def __post_init__(self):
        if (
            min(self.oven, self.cycle, self.bag, self.speed, self.stop, self.age) <= 0
            or self.prep < 0
        ):
            raise ValueError("Parametri non validi")
        if any(not 0 <= a < b <= 1440 for a, b in self.shifts):
            raise ValueError("Turno non valido")


@dataclass(frozen=True)
class Trip:
    orders: tuple[Order, ...]
    batches: tuple[tuple[int, int], ...]  # start, pizzas
    depart: int
    visits: tuple[int, ...]
    end: int
    rider: int
    km: float
    start: int  # prep begins


def ride(point, other, cfg):
    return ceil(round(60 * dist(point, other) / cfg.speed, 9))


def options(group, existing, now, cfg):
    delivery = group[0].point is not None
    size = sum(o.pizzas for o in group)
    if delivery and size > cfg.bag:
        return
    used = Counter()
    for t in existing:
        for tick, n in t.batches:
            used[tick] += n
    first = group[0]
    origin = (0, 0)
    travel = ride(origin, first.point, cfg) if delivery else 0
    # Try all relevant departure minutes. Waiting before a window is allowed.
    latest = first.due + first.width - 1 - travel if delivery else first.due
    earliest = (
        max(now + cfg.prep + cfg.cycle, first.due - cfg.age) if delivery else latest
    )
    for depart in range(latest, earliest - 1, -1):
        at, visits, km, point = depart, [], 0.0, origin
        if delivery:
            for o in group:
                km += dist(point, o.point)
                at = max(o.due, at + ride(point, o.point, cfg))
                if at >= o.due + o.width:
                    break
                visits.append(at)
                at += cfg.stop
                point = o.point
            if len(visits) != len(group):
                continue
            km += dist(point, origin)
            at += ride(point, origin, cfg)
            rider = next(
                (
                    i
                    for i, (a, b) in enumerate(cfg.shifts)
                    if a <= depart
                    and at <= b
                    and all(
                        t.rider != i or t.end <= depart or at <= t.depart
                        for t in existing
                    )
                ),
                None,
            )
            if rider is None:
                continue
        else:
            visits.append(depart)
            rider = -1
        # Reserve latest available shared oven cycles. Conservative age for the whole load.
        remaining, batches = size, []
        tick = (depart // cfg.cycle - 1) * cfg.cycle
        while remaining and tick >= max(
            now + cfg.prep, visits[-1] - cfg.age - cfg.cycle, 0
        ):
            take = min(remaining, cfg.oven - used[tick])
            if take:
                batches.append((tick, take))
                remaining -= take
            tick -= cfg.cycle
        if remaining:
            continue
        start = batches[-1][0] - cfg.prep
        if start >= 0:
            yield Trip(
                group, tuple(batches), depart, tuple(visits), at, rider, km, start
            )


def insert(order, trips, cfg, combine=True):
    """Return a new feasible plan or None. Never mutate the previous reservations."""
    now = order.received
    best, result = None, None
    for old in [None, *trips] if combine and order.point is not None else [None]:
        if old and (old.rider < 0 or len(old.orders) != 1 or old.start <= now):
            continue
        keep = [t for t in trips if t is not old]
        groups = (
            [(order,)] if not old else [(order, old.orders[0]), (old.orders[0], order)]
        )
        for group in groups:
            for candidate in options(group, keep, now, cfg):
                extra = candidate.km - (old.km if old else 0)
                busy = (
                    candidate.end
                    - candidate.depart
                    - (old.end - old.depart if old else 0)
                )
                score = (
                    round(extra, 6),
                    busy,
                    candidate.visits[group.index(order)],
                    -candidate.depart,
                )
                if best is None or score < best:
                    best, result = score, keep + [candidate]
    return result


def suggest(order, windows, trips, cfg):
    """Score only executable windows, with independent alternative reservations."""
    base = sum(t.km for t in trips)
    ranked = []
    for due, width in windows:
        if width <= 0 or due < 0 or due + width > 1440:
            continue
        plan = insert(replace(order, due=due, width=width), trips, cfg)
        if plan is not None:
            ranked.append((round(sum(t.km for t in plan) - base, 6), due, width, plan))
    return sorted(ranked, key=lambda item: item[:3])


def replay(orders, cfg, mode):
    if mode not in ("single", "pair", "suggest"):
        raise ValueError("Strategia sconosciuta")
    trips, missed, events, seen = [], [], [], set()
    for o in orders:
        if (
            o.id in seen
            or o.pizzas < 1
            or not 0 <= o.due < o.due + o.width <= 1440
            or events
            and o.received < events[-1][0]
        ):
            raise ValueError("Sequenza o ordine non valido")
        seen.add(o.id)
        if mode == "suggest" and o.point is not None:
            choices = suggest(
                o, [(o.due + delta, o.width) for delta in (0, 15, 30)], trips, cfg
            )
            proposal = choices[0][3] if choices else None
        else:
            proposal = insert(o, trips, cfg, mode != "single")
        if proposal is None:
            missed.append(o.id)
        else:
            trips = proposal
        events.append((o.received, o.id, tuple(trips)))
    return trips, missed, events
