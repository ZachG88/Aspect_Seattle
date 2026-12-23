"""Hide small totals of fire and medical calls in each neighborhood.

Zach approved hiding totals under 20. That is not enough alone: a hidden total
could be worked out from the ones still shown, by subtracting. So this also hides
whatever would allow that. docs/data-sources.md explains the rules.
"""

from collections import defaultdict
from collections.abc import Iterable
from typing import NamedTuple

MIN_SHOWN = 20


class Cell(NamedTuple):
    """One total. `kind` is None for all kinds together."""

    name: str
    years_ago: int
    days: int
    kind: str | None


def hidden_cells(counts: dict[Cell, int]) -> set[Cell]:
    """The totals that must not be shown.

    `counts` needs every combination, zeros included.
    """
    hidden = {cell for cell, n in counts.items() if n < MIN_SHOWN}
    by_period, by_kind, by_place = (
        defaultdict(list),
        defaultdict(list),
        defaultdict(list),
    )
    for cell in counts:
        by_period[cell._replace(days=0)].append(cell)
        by_place[cell._replace(name="")].append(cell)
        if cell.kind is not None:
            by_kind[cell._replace(kind=None)].append(cell)

    # Longer periods contain shorter ones, so two totals give the calls between
    # them. Hide the shorter one if those are few.
    for cells in by_period.values():
        longer = None
        for cell in sorted(cells, key=lambda c: -c.days):
            if cell in hidden:
                continue
            if longer is not None and counts[longer] - counts[cell] < MIN_SHOWN:
                hidden.add(cell)
            else:
                longer = cell

    # Hiding in one direction can call for more in the other, so repeat.
    before = -1
    while len(hidden) != before:
        before = len(hidden)
        for total, cells in by_kind.items():
            # Three shown groups would add up to a hidden total.
            _protect(hidden, counts, cells, everything=total in hidden)
        for cells in by_place.values():
            # The city's total less the shown neighborhoods leaves the hidden ones.
            _protect(hidden, counts, cells)
    return hidden


def _protect(
    hidden: set[Cell],
    counts: dict[Cell, int],
    cells: Iterable[Cell],
    everything: bool = False,
) -> None:
    """Hide more of `cells`, whose sum is known, until the hidden ones are safe.

    They are once there are two or more that add up to at least MIN_SHOWN.
    """
    out = [cell for cell in cells if cell in hidden]
    if not out and not everything:
        return
    rest = sorted(
        (cell for cell in cells if cell not in hidden),
        key=lambda cell: (counts[cell], cell.name, cell.kind or ""),
    )
    for cell in rest:
        enough = len(out) >= 2 and sum(counts[c] for c in out) >= MIN_SHOWN
        if enough and not everything:
            return
        hidden.add(cell)
        out.append(cell)
