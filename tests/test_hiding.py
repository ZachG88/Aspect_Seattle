"""Each case gives the counts that matter. Every other one is 1,000 per 30 days,
so nothing else is small. "all" stands for every kind together.
"""

import random

from api.hiding import MIN_SHOWN, Cell, hidden_cells

DAYS = (30, 60, 90)
KINDS = ("a", "b", "c")


def hidden(names=("X", "Y", "Z"), **changes):
    """What is hidden, as "X 30 a". `changes` maps X_30_a to a count."""
    counts = {}
    for name in names:
        for days in DAYS:
            for kind in KINDS:
                value = changes.get(f"{name}_{days}_{kind}", days * 100 // 3)
                counts[Cell(name, 0, days, kind)] = value
            counts[Cell(name, 0, days, None)] = sum(
                counts[Cell(name, 0, days, kind)] for kind in KINDS
            )
    return {f"{c.name} {c.days} {c.kind or 'all'}" for c in hidden_cells(counts)}


def test_shows_20_and_hides_19():
    assert hidden(X_30_a=20) == set()
    assert "X 30 a" in hidden(X_30_a=19)


def test_hiding_one_kind_hides_a_second_one():
    # Otherwise the total less b and c gives a. b is the smaller of the two.
    found = hidden(X_30_a=5, X_30_b=30, X_30_c=40)
    assert {"X 30 a", "X 30 b"} <= found
    assert "X 30 c" not in found
    assert "X 30 all" not in found


def test_hides_a_third_kind_when_two_are_still_few():
    # a and b would be known to add up to 8.
    found = hidden(X_30_a=5, X_30_b=3, X_30_c=100)
    assert {"X 30 a", "X 30 b", "X 30 c"} <= found


def test_a_small_total_hides_every_kind():
    found = hidden(X_30_a=0, X_30_b=0, X_30_c=19)
    assert {"X 30 all", "X 30 a", "X 30 b", "X 30 c"} <= found


def test_hiding_one_neighborhood_hides_a_second_one():
    # Otherwise the city's total less Y and Z gives X. Y is the smaller.
    found = hidden(X_30_a=5, X_30_b=5, X_30_c=5, Y_30_a=500, Z_30_a=600)
    assert {"X 30 all", "Y 30 all"} <= found
    assert "Z 30 all" not in found


def test_two_hidden_neighborhoods_must_reach_20_together():
    small = {f"{name}_30_{kind}": 3 for name in "XY" for kind in KINDS}
    found = hidden(**small)  # 9 each, so 18 together.
    assert "Z 30 all" in found
    found = hidden(**small | {"Y_30_c": 5})  # 9 and 11.
    assert "Z 30 all" not in found


def test_hides_the_shorter_of_two_periods_that_are_close():
    # 119 less 100 would show that 19 calls came in the 30 days before the last.
    found = hidden(X_30_a=100, X_60_a=119, X_90_a=200)
    assert "X 30 a" in found
    assert not {"X 60 a", "X 90 a"} & found
    assert hidden(X_30_a=100, X_60_a=120, X_90_a=200) == set()


def test_compares_with_the_next_period_that_is_shown():
    # 60 days is hidden (190 to 200), so 30 days is compared with 90.
    found = hidden(X_30_a=175, X_60_a=190, X_90_a=200)
    assert "X 60 a" in found
    assert "X 30 a" not in found


def places(**groups):
    """What is hidden over 30 days, given each place's counts of a, b and c."""
    counts = {
        f"{name}_30_{kind}": n
        for name, row in groups.items()
        for kind, n in zip(KINDS, row, strict=True)
    }
    found = hidden(names=tuple(groups), **counts)
    return {cell.replace(" 30", "") for cell in found if " 30 " in cell}


def test_repeats_until_a_neighborhood_hidden_late_is_safe_too():
    found = places(W=(23, 267, 150), X=(5, 101, 29), Y=(138, 49, 205), Z=(250, 83, 55))
    # X's a is small, so W's a, the next smallest in the city, is hidden. That
    # leaves 440 - 267 - 150 = 23, so W needs a second hidden kind as well.
    assert "W a" in found
    assert "W c" in found
    assert "W all" not in found


def test_a_total_hidden_to_protect_another_hides_its_kinds():
    found = places(W=(42, 73, 74), X=(4, 272, 13), Y=(28, 29, 205), Z=(1, 5, 8))
    # Z's total is 14, so W's 189, the next smallest, is hidden. Its three kinds
    # would add up to it.
    assert {"Z all", "W all", "W a", "W b", "W c"} <= found


def test_no_made_up_city_gives_a_hidden_total_away():
    """States each rule again, apart from the code, and tries 300 small cities."""
    pick = random.Random(1)
    for _ in range(300):
        counts = {}
        for name in "WXYZ":
            slices = {kind: 0 for kind in KINDS}
            for days in DAYS:
                for kind in KINDS:
                    slices[kind] += pick.choice([0, 3, 9, 15, 25, 60, 150, 300])
                    counts[Cell(name, 0, days, kind)] = slices[kind]
                counts[Cell(name, 0, days, None)] = sum(slices.values())
        found = hidden_cells(counts)

        def safe(cells, counts=counts, found=found):
            """Nothing is hidden, or too much to tell which is which."""
            out = [counts[cell] for cell in cells if cell in found]
            return not out or (len(out) > 1 and sum(out) >= MIN_SHOWN)

        assert all(n >= MIN_SHOWN for cell, n in counts.items() if cell not in found)
        for days in DAYS:
            for kind in (None, *KINDS):
                column = [Cell(name, 0, days, kind) for name in "WXYZ"]
                assert safe(column) or all(cell in found for cell in column)
            for name in "WXYZ":
                kinds = [Cell(name, 0, days, kind) for kind in KINDS]
                if Cell(name, 0, days, None) in found:
                    assert all(cell in found for cell in kinds)
                else:
                    assert safe(kinds)
        for name in "WXYZ":
            for kind in (None, *KINDS):
                shown = [
                    counts[cell]
                    for days in DAYS
                    if (cell := Cell(name, 0, days, kind)) not in found
                ]
                between = zip(shown, shown[1:], strict=False)
                assert all(more - less >= MIN_SHOWN for less, more in between)
