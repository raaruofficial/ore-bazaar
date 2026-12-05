#!/usr/bin/env python3
"""Independent recount of the ORE BAZAAR town fold.

A second implementation of the town tracker's rules (src/town.js),
written from the fixture files alone: per-keeper aggregates, stall
holders/tiers/darkness, streaks, rivalries, merchant-report figures
(day-by-day, best pitches), and every gazette line. The capture rig
dumps the JS tracker's fold (__bazaar.recountAll) and diffs it
against this output — the two must agree exactly (floats to 1e-9).

Usage: python3 tools/recount.py > /tmp/bazaar-recount.json
"""
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(__file__), "..", "public", "fixtures")
ROUND_ORDER = ["round-ordinary-1", "round-ordinary-2", "round-ordinary-3",
               "round-crowded", "round-motherlode"]


def tier_for_lifetime(lamports):
    if lamports >= 6500000000:
        return 3
    if lamports >= 4500000000:
        return 2
    if lamports >= 2500000000:
        return 1
    return 0


def pitch_name(tile):
    if tile == 12:
        return "the centre pitch"
    row, col = tile // 5, tile % 5
    ns = "north" if row <= 1 else ("south" if row >= 3 else "")
    ew = "west" if col <= 1 else ("east" if col >= 3 else "")
    return "the " + "-".join(x for x in (ns, ew) if x) + " stalls"


# The town plan (mirrors src/layout.js exactly): slots in
# prominence order; pitches are dealt to slots by holder lifetime
# deployed (desc, ties by lower tile), un-held tiles count 0.
SLOT_TABLE = [
    (3.0, 7.3, -158), (-3.0, 7.3, 158), (5.87, 5.87, -135), (-5.87, 5.87, 135),
    (8.3, 0, -90), (-8.3, 0, 90), (5.87, -5.87, -45), (0, -8.3, 0),
    (-5.87, -5.87, 45), (-3.4, 10.4, 90), (3.4, 10.4, -90), (-3.4, 13.6, 90),
    (3.4, 13.6, -90), (-12.2, 5.5, 90), (12.2, 5.5, -90), (-3.4, 16.8, 90),
    (3.4, 16.8, -90), (-12.2, 0.5, 90), (12.2, 0.5, -90), (-1.9, -11.8, 0),
    (-12.2, -4.5, 90), (12.2, -4.5, -90), (1.9, -11.8, 0), (-5.6, -11.8, 0),
    (5.6, -11.8, 0),
]


def jitter_deg(tile):
    return ((tile * 29) % 7) - 3


def fmt_sol(lamports):
    # JS (n/1e9).toFixed(4); fixture amounts are multiples of 100000
    # lamports, so the 4-decimal rendering is exact.
    return f"{lamports / 1e9:.4f}"


class Keeper:
    def __init__(self):
        self.deploys = 0
        self.sol = 0
        self.wins = 0
        self.days = set()
        self.per_tile = [0] * 25
        self.per_day = {}  # day -> dict
        self.win_streak = 0
        self.best_win_streak = 0
        self.first_day = None
        self.last_day = None
        self.dark_since = None
        self.dark_reported = False


def main():
    records = {}
    keepers = {}
    tile_sol = {}  # tile -> {id: sol}
    gazette = []
    contests = {}  # "a|b" -> {"count": shared in-the-money days, "per_tile": dict, "reported": bool}
    day = 0
    days_closed = 0
    last_winning_tile = None
    tile_win_streak = 0
    motherlode_by_day = []
    current = {}  # id -> {"sol","tiles"(list, insertion order),"per_tile":{}}

    def keeper(kid):
        if kid not in keepers:
            keepers[kid] = Keeper()
        return keepers[kid]

    for name in ROUND_ORDER:
        with open(os.path.join(ROOT, "rounds", name + ".json")) as f:
            events = sorted(json.load(f), key=lambda e: e["seq"])
        for ev in events:
            kind = ev["kind"]
            if kind == "round_open":
                day += 1
                current = {}
                for m in ev.get("miners", []):
                    records[m["id"]] = m
            elif kind == "deploy":
                k = keeper(ev["miner"])
                k.deploys += 1
                k.sol += ev["amount_lamports"]
                t = ev["tile"]
                if 0 <= t < 25:
                    k.per_tile[t] += ev["amount_lamports"]
                    tile_sol.setdefault(t, {})
                    tile_sol[t][ev["miner"]] = tile_sol[t].get(ev["miner"], 0) + ev["amount_lamports"]
                k.days.add(day)
                if k.first_day is None:
                    k.first_day = day
                k.last_day = day
                d = k.per_day.get(day)
                if d is None:
                    d = {"round": ev["round"], "sol": 0, "deploys": 0, "tiles": set(),
                         "won": False, "best_tile": -1, "best_tile_sol": 0}
                    k.per_day[day] = d
                d["sol"] += ev["amount_lamports"]
                d["deploys"] += 1
                d["tiles"].add(t)
                c = current.get(ev["miner"])
                if c is None:
                    c = {"sol": 0, "tiles": [], "tile_set": set(), "per_tile": {}}
                    current[ev["miner"]] = c
                c["sol"] += ev["amount_lamports"]
                if t not in c["tile_set"]:
                    c["tile_set"].add(t)
                    c["tiles"].append(t)
                c["per_tile"][t] = c["per_tile"].get(t, 0) + ev["amount_lamports"]
                if c["per_tile"][t] > d["best_tile_sol"]:
                    d["best_tile_sol"] = c["per_tile"][t]
                    d["best_tile"] = t
            elif kind == "round_close":
                days_closed += 1
                win_tile = ev["winning_tile"]
                champ, champ_sol = None, -1
                for kid, c in current.items():
                    k = keeper(kid)
                    if win_tile in c["tile_set"]:
                        k.wins += 1
                        d = k.per_day.get(day)
                        if d is not None:
                            d["won"] = True
                        k.win_streak += 1
                        k.best_win_streak = max(k.best_win_streak, k.win_streak)
                        s = c["per_tile"].get(win_tile, 0)
                        if s > champ_sol or (s == champ_sol and champ is not None and kid < champ):
                            champ, champ_sol = kid, s
                    else:
                        k.win_streak = 0
                for kid, k in keepers.items():
                    if kid not in current:
                        k.win_streak = 0

                def line(kind_, text):
                    gazette.append({"day": day, "round": ev["round"], "kind": kind_, "text": text})

                if champ is not None and champ in records:
                    line("champion",
                         f"{records[champ]['handle']}.skr took {pitch_name(win_tile)} — "
                         f"{fmt_sol(champ_sol)} SOL on tile {win_tile}.")
                if win_tile == last_winning_tile:
                    tile_win_streak += 1
                else:
                    tile_win_streak = 1
                last_winning_tile = win_tile
                if tile_win_streak >= 2:
                    line("tile-streak", f"Tile {win_tile} has paid out {tile_win_streak} days running.")
                for kid in sorted(k for k, kk in keepers.items() if kk.win_streak >= 2):
                    line("streak", f"{records[kid]['handle']}.skr is in the money "
                                   f"{keepers[kid].win_streak} days running.")
                winners = sorted(kid for kid, c in current.items() if win_tile in c["tile_set"])
                new_rivalries = []
                for i in range(len(winners)):
                    for j in range(i + 1, len(winners)):
                        a, b = winners[i], winners[j]
                        key = a + "|" + b
                        c = contests.setdefault(key, {"count": 0, "per_tile": {}, "reported": False})
                        c["count"] += 1
                        c["per_tile"][win_tile] = c["per_tile"].get(win_tile, 0) + 1
                        if c["count"] >= 2 and not c["reported"]:
                            c["reported"] = True
                            new_rivalries.append((a, b, c))
                # Editorial cap (mirrors town.js): a crossed pair
                # prints only if it is the headline rivalry of at
                # least one keeper (top-contest rule), at most two
                # per day — mutual first, then count, then pair key.
                def best_rival_now(kid):
                    best = None
                    for key2, c2 in contests.items():
                        a2, b2 = key2.split("|")
                        if a2 != kid and b2 != kid:
                            continue
                        other = b2 if a2 == kid else a2
                        if best is None or c2["count"] > best["count"] or \
                                (c2["count"] == best["count"] and other < best["id"]):
                            best = {"id": other, "count": c2["count"]}
                    return best if best and best["count"] >= 2 else None

                crossed = []
                for a, b, c in new_rivalries:
                    ta, tb = best_rival_now(a), best_rival_now(b)
                    a_side = ta is not None and ta["id"] == b
                    b_side = tb is not None and tb["id"] == a
                    if not a_side and not b_side:
                        continue
                    crossed.append((a, b, c, a_side and b_side))
                crossed.sort(key=lambda r: (0 if r[3] else 1, -r[2]["count"], r[0] + "|" + r[1]))
                for a, b, c, _mutual in crossed[:2]:
                    top_tile, top_n = -1, -1
                    for t, n in c["per_tile"].items():
                        if n > top_n:
                            top_n, top_tile = n, t
                    line("rivalry",
                         f"{records[a]['handle']}.skr and {records[b]['handle']}.skr keep landing "
                         f"in the money together — {c['count']} days shared on the winning pitch, "
                         f"most on tile {top_tile}.")
                for kid in sorted(keepers.keys()):
                    k = keepers[kid]
                    if kid in current:
                        if k.dark_since is not None and day - k.dark_since >= 2:
                            line("return", f"{records[kid]['handle']}.skr is back at the plaza after "
                                           f"{day - k.dark_since} dark days.")
                        k.dark_since = None
                        k.dark_reported = False
                    elif k.first_day is not None and len(k.days) >= 2:
                        if k.dark_since is None:
                            k.dark_since = day
                        if not k.dark_reported:
                            k.dark_reported = True
                            line("dark", f"{records[kid]['handle']}.skr’s stall stood dark today.")
            elif kind == "motherlode":
                motherlode_by_day.append({"day": day, "tile": ev["tile"],
                                          "amount_ore_atomic": ev["amount_ore_atomic"]})
                champ, champ_sol = None, -1
                for kid, c in current.items():
                    s = c["per_tile"].get(ev["tile"], 0)
                    if s > champ_sol or (s == champ_sol and champ is not None and kid < champ):
                        champ, champ_sol = kid, s
                text = (f"THE GOLDEN CARAVAN — {ev['amount_ore_atomic'] / 1e11:.2f} "
                        f"ORE fell on tile {ev['tile']}.")
                if champ is not None and champ in records:
                    text += f" {records[champ]['handle']}.skr takes the day of dreams."
                gazette.append({"day": day, "round": ev["round"], "kind": "motherlode", "text": text})

    def holder_of(tile):
        ts = tile_sol.get(tile)
        if not ts:
            return None
        best, best_sol = None, -1
        for kid, s in ts.items():
            if s > best_sol or (s == best_sol and best is not None and kid < best):
                best, best_sol = kid, s
        return best

    def top_rival(kid):
        best = None
        for key, c in contests.items():
            a, b = key.split("|")
            if a != kid and b != kid:
                continue
            other = b if a == kid else a
            if best is None or c["count"] > best["count"] or (c["count"] == best["count"] and other < best["id"]):
                best = {"id": other, "count": c["count"]}
        return best if best and best["count"] >= 2 else None

    keepers_out = {}
    for kid in sorted(keepers.keys()):
        k = keepers[kid]
        top_tile, top_sol = -1, 0
        for i in range(25):
            if k.per_tile[i] > top_sol:
                top_sol, top_tile = k.per_tile[i], i
        days = []
        for dnum in sorted(k.per_day.keys()):
            d = k.per_day[dnum]
            days.append({"day": dnum, "round": d["round"], "sol": d["sol"],
                         "deploys": d["deploys"], "tiles": len(d["tiles"]),
                         "won": d["won"], "bestTile": d["best_tile"]})
        best_tiles = []
        order = sorted(range(25), key=lambda t: (-k.per_tile[t], t))
        for t in order:
            if k.per_tile[t] > 0 and len(best_tiles) < 3:
                best_tiles.append({"tile": t, "sol": k.per_tile[t],
                                   "share": (k.per_tile[t] / k.sol) if k.sol > 0 else 0})
        keepers_out[kid] = {
            "deploys": k.deploys, "sol": k.sol, "wins": k.wins,
            "daysActive": len(k.days), "perTile": k.per_tile, "topTile": top_tile,
            "winStreak": k.win_streak, "bestWinStreak": k.best_win_streak,
            "days": days, "bestTiles": best_tiles, "rival": top_rival(kid),
            "homeTile": top_tile,
            "holdsHome": top_tile >= 0 and holder_of(top_tile) == kid,
        }

    stalls = []
    for t in range(25):
        h = holder_of(t)
        tier = tier_for_lifetime(records[h]["lifetime_deployed_lamports"]) if h else 0
        dark = False
        if h and days_closed >= 1:
            hk = keepers[h]
            dark = len(hk.days) >= 2 and days_closed not in hk.per_day
        stalls.append({"tile": t, "holder": h, "tier": tier, "dark": dark})

    def lifetime_of(tile):
        h = holder_of(tile)
        if not h:
            return 0
        return records[h]["lifetime_deployed_lamports"] if h in records else 0

    order = sorted(range(25), key=lambda t: (-lifetime_of(t), t))
    layout = [None] * 25
    for rank, t in enumerate(order):
        sx, sz, sface = SLOT_TABLE[rank]
        layout[t] = {"tile": t, "slot": rank, "x": sx, "z": sz,
                     "faceDeg": sface + jitter_deg(t)}

    out = {
        "daysClosed": days_closed,
        "keepers": keepers_out,
        "stalls": stalls,
        "gazette": gazette,
        "motherlodeByDay": motherlode_by_day,
        "layout": layout,
    }
    json.dump(out, sys.stdout, indent=1, sort_keys=False)
    print()


if __name__ == "__main__":
    main()
