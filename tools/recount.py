#!/usr/bin/env python3
"""Independent recount of the ORE BAZAAR v3 town fold + extract
verification.

Two jobs:
1. A second implementation of the town tracker's rules
   (src/town.js), written from the extract files alone: per-keeper
   aggregates, stall holders (excess rule)/tiers/darkness, streaks,
   rivalries, settlement tallies (per-day deltas, sat-out results),
   merchant-report figures, and every gazette line. The capture rig
   dumps the JS tracker's fold (__bazaar.recountAll) and diffs it
   against this output — the two must agree exactly (floats to
   1e-9) via tools/compare.py. The dump goes to stdout.

2. EXTRACT VERIFICATION (stderr + exit code): the popup math is
   recounted from first principles — per round, per-wallet deployed
   is re-summed from the deploy events; the recorded pools on
   round_close are re-split pro-rata with an independent
   largest-remainder implementation and compared EXACTLY against
   the settlement event's deltas; pool sums and tile totals are
   checked against round_close. Any failure exits 1.

Usage: python3 tools/recount.py > /tmp/bazaar-py-recount.json
"""
import json
import os
import sys
from decimal import Decimal, ROUND_HALF_UP

ROOT = os.path.join(os.path.dirname(__file__), "..", "public", "fixtures")

with open(os.path.join(ROOT, "manifest.json")) as f:
    MANIFEST = json.load(f)
ROUND_FILES = MANIFEST["rounds"]
with open(os.path.join(ROOT, "miners.json")) as f:
    MINERS = json.load(f)


def tier_for_lifetime(lamports):
    if lamports is None:
        return 0
    if lamports >= 10000000000000:
        return 3
    if lamports >= 1500000000000:
        return 2
    if lamports >= 250000000000:
        return 1
    return 0


def pitch_name(tile):
    if tile == 12:
        return "the centre pitch"
    row, col = tile // 5, tile % 5
    ns = "north" if row <= 1 else ("south" if row >= 3 else "")
    ew = "west" if col <= 1 else ("east" if col >= 3 else "")
    return "the " + "-".join(x for x in (ns, ew) if x) + " stalls"


def name_of(rec):
    if not rec:
        return ""
    return rec["handle"] + ".skr" if rec.get("skr") else rec["handle"]


def fmt_mult(milli):
    return f"{milli // 1000}.{(milli % 1000) // 100}"


def _to_fixed(x, places):
    # JS Number.prototype.toFixed: rounds the EXACT double value,
    # ties away from zero (for positives). Decimal(float) is exact.
    q = Decimal(1).scaleb(-places)
    return str(Decimal(x).quantize(q, rounding=ROUND_HALF_UP))


def fmt_sol(lamports):
    return _to_fixed(lamports / 1e9, 4)


def fmt_ore(raw):
    return _to_fixed(raw / 1e11, 2)


# THE BOARD GRID (v4 — mirrors src/layout.js exactly): tile N
# stands on plot N, row-major from the north-west corner on a
# 5.0 pitch; tile 12 shares its plot with the bell (stall on the
# plot's south side). Facing = dominant axis toward the centre,
# exact diagonals on diagonal tiles.
PITCH = 5.0


def plot_of(tile):
    row, col = tile // 5, tile % 5
    return (col - 2) * PITCH, (row - 2) * PITCH


def face_deg_of(tile):
    if tile == 12:
        return 0
    col, row = (tile % 5) - 2, (tile // 5) - 2
    ax, az = abs(col), abs(row)
    if ax > az:
        return 90 if col < 0 else -90
    if az > ax:
        return 0 if row < 0 else 180
    if col < 0 and row < 0:
        return 45
    if col > 0 and row < 0:
        return -45
    if col < 0 and row > 0:
        return 135
    return -135


def stand_of(tile):
    x, z = plot_of(tile)
    if tile == 12:
        return x, z + 1.0
    return x, z


class Keeper:
    def __init__(self):
        self.deploys = 0
        self.sol = 0
        self.wins = 0
        self.days = set()
        self.per_tile = [0] * 25
        self.per_day = {}
        self.win_streak = 0
        self.best_win_streak = 0
        self.first_day = None
        self.last_day = None
        self.dark_since = None
        self.dark_reported = False
        self.ore_gained_raw = 0
        self.sol_returned = 0
        self.sol_gained = 0
        self.sol_lost = 0
        self.rounds_sat = 0
        self.sol_preserved = 0
        self.missed_ore_raw = 0
        self.best_mult_milli = 0


def blank_day(rnd):
    return {"round": rnd, "sol": 0, "deploys": 0, "tiles": set(), "won": False,
            "best_tile": -1, "best_tile_sol": 0, "went": False, "deployed": 0,
            "returned": 0, "ore_raw": 0, "net": 0, "mult_milli": 0,
            "preserved": 0, "missed_ore_raw": 0}


# ---------------- extract verification ----------------

def largest_remainder_split(pool, weights):
    total = sum(weights.values())
    if pool <= 0 or total <= 0:
        return {k: 0 for k in weights}
    base = {}
    frac = []
    used = 0
    for k, w in weights.items():
        num = pool * w
        b = num // total
        base[k] = b
        used += b
        frac.append((num % total, k))
    frac.sort(key=lambda x: (-x[0], x[1]))
    for i in range(pool - used):
        base[frac[i][1]] += 1
    return base


def verify_round(events):
    fails = []
    rid = None
    deployed = {}
    per_tile = [0] * 25
    close = None
    settle = None
    for ev in events:
        if ev["kind"] == "round_open":
            rid = ev["round"]
        elif ev["kind"] == "deploy":
            deployed[ev["miner"]] = deployed.get(ev["miner"], 0) + ev["amount_lamports"]
            per_tile[ev["tile"]] += ev["amount_lamports"]
        elif ev["kind"] == "round_close":
            close = ev
        elif ev["kind"] == "settlement":
            settle = ev
    if close is None or settle is None:
        return [f"round {rid}: missing close or settlement event"]
    if sum(deployed.values()) != close["total_deployed_lamports"]:
        fails.append(f"round {rid}: deploy sum != round_close total")
    if per_tile[close["winning_tile"]] != close["winning_tile_lamports"]:
        fails.append(f"round {rid}: winning tile sum != round_close winning_tile_lamports")
    win = close["winning_tile"]
    win_stakes = {}
    for ev in events:
        if ev["kind"] == "deploy" and ev["tile"] == win:
            win_stakes[ev["miner"]] = win_stakes.get(ev["miner"], 0) + ev["amount_lamports"]
    ret = largest_remainder_split(close["total_returned_lamports"], win_stakes)
    ore = largest_remainder_split(close["ore_pool_raw"], win_stakes)
    if sum(ret.values()) != close["total_returned_lamports"]:
        fails.append(f"round {rid}: returned split does not sum to pool")
    if sum(ore.values()) != close["ore_pool_raw"]:
        fails.append(f"round {rid}: ore split does not sum to pool")
    sd = settle["deltas"]
    if set(sd.keys()) != set(deployed.keys()):
        fails.append(f"round {rid}: settlement delta wallets != deployers")
    for w, dep in deployed.items():
        got = sd.get(w)
        if got is None:
            continue
        if got[0] != dep:
            fails.append(f"round {rid}: {w} deployed {got[0]} != events {dep}")
        if got[1] != ret.get(w, 0):
            fails.append(f"round {rid}: {w} returned {got[1]} != recount {ret.get(w, 0)}")
        if got[2] != ore.get(w, 0):
            fails.append(f"round {rid}: {w} ore {got[2]} != recount {ore.get(w, 0)}")
    if settle["returned_pool_lamports"] != close["total_returned_lamports"]:
        fails.append(f"round {rid}: settlement pool != close pool (SOL)")
    if settle["ore_pool_raw"] != close["ore_pool_raw"]:
        fails.append(f"round {rid}: settlement pool != close pool (ORE)")
    return fails


# ---------------- the fold (mirrors src/town.js) ----------------

def main():
    records = {}
    for m in MINERS:
        records[m["id"]] = m
    keepers = {}
    tile_sol = {}
    gazette = []
    contests = {}
    best_rival = {}
    day = 0
    days_closed = 0
    last_winning_tile = None
    tile_win_streak = 0
    motherlode_by_day = []
    current = {}
    current_round = None

    def keeper(kid):
        if kid not in keepers:
            keepers[kid] = Keeper()
        return keepers[kid]

    def holder_of(tile):
        ts = tile_sol.get(tile)
        if not ts:
            return None
        best, best_score, best_sol = None, None, -1
        for kid, s in ts.items():
            k = keepers.get(kid)
            score = s - (k.sol if k else 0) / 25
            if best is None or score > best_score or \
                    (score == best_score and (s > best_sol or (s == best_sol and kid < best))):
                best, best_score, best_sol = kid, score, s
        return best

    all_fails = []
    for name in ROUND_FILES:
        with open(os.path.join(ROOT, "rounds", name)) as f:
            events = sorted(json.load(f), key=lambda e: e["seq"])
        all_fails += verify_round(events)
        for ev in events:
            kind = ev["kind"]
            if kind == "round_open":
                day += 1
                current_round = ev["round"]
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
                    d = blank_day(ev["round"])
                    k.per_day[day] = d
                d["sol"] += ev["amount_lamports"]
                d["deploys"] += 1
                d["tiles"].add(t)
                c = current.get(ev["miner"])
                if c is None:
                    c = {"sol": 0, "tiles": set(), "per_tile": {}}
                    current[ev["miner"]] = c
                c["sol"] += ev["amount_lamports"]
                c["tiles"].add(t)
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
                    if win_tile in c["tiles"]:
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
                         f"{name_of(records[champ])} took {pitch_name(win_tile)} — "
                         f"{fmt_sol(champ_sol)} SOL on tile {win_tile}.")
                if win_tile == last_winning_tile:
                    tile_win_streak += 1
                else:
                    tile_win_streak = 1
                last_winning_tile = win_tile
                if tile_win_streak >= 2:
                    line("tile-streak", f"Tile {win_tile} has paid out {tile_win_streak} days running.")
                streakers = sorted(
                    (kid for kid, kk in keepers.items() if kk.win_streak >= 3),
                    key=lambda kid: (-keepers[kid].win_streak, kid))[:3]
                for kid in streakers:
                    line("streak", f"{name_of(records[kid])} is in the money "
                                   f"{keepers[kid].win_streak} days running.")
                winners = sorted(kid for kid, c in current.items() if win_tile in c["tiles"])
                new_rivalries = []
                for i in range(len(winners)):
                    for j in range(i + 1, len(winners)):
                        a, b = winners[i], winners[j]
                        key = a + "|" + b
                        c = contests.setdefault(key, {"count": 0, "per_tile": {}, "reported": False})
                        c["count"] += 1
                        c["per_tile"][win_tile] = c["per_tile"].get(win_tile, 0) + 1
                        for x, other in ((a, b), (b, a)):
                            cur = best_rival.get(x)
                            if cur is None or c["count"] > cur["count"] or \
                                    (c["count"] == cur["count"] and other < cur["id"]):
                                best_rival[x] = {"id": other, "count": c["count"]}
                        if c["count"] >= 2 and not c["reported"]:
                            c["reported"] = True
                            new_rivalries.append((a, b, c))

                def best_rival_now(kid):
                    bb = best_rival.get(kid)
                    return bb if bb and bb["count"] >= 2 else None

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
                         f"{name_of(records[a])} and {name_of(records[b])} keep landing "
                         f"in the money together — {c['count']} days shared on the winning pitch, "
                         f"most on tile {top_tile}.")
                holders_now = set()
                for t in range(25):
                    hh = holder_of(t)
                    if hh:
                        holders_now.add(hh)
                for kid in sorted(keepers.keys()):
                    if kid not in holders_now:
                        continue
                    k = keepers[kid]
                    if kid in current:
                        if k.dark_since is not None and day - k.dark_since >= 2:
                            line("return", f"{name_of(records[kid])} is back at the plaza after "
                                           f"{day - k.dark_since} dark days.")
                        k.dark_since = None
                        k.dark_reported = False
                    elif k.first_day is not None and len(k.days) >= 2:
                        if k.dark_since is None:
                            k.dark_since = day
                        if not k.dark_reported:
                            k.dark_reported = True
                            line("dark", f"{name_of(records[kid])}’s stall stood dark today.")
            elif kind == "settlement":
                win_tile = ev["winning_tile"]
                win_tile_total = sum(c["per_tile"].get(win_tile, 0) for c in current.values())
                deltas = {}
                payday = None
                mult_best = None
                for kid, triple in ev["deltas"].items():
                    dep, ret, ore_raw = triple
                    k = keeper(kid)
                    d = k.per_day.get(day)
                    if d is None:
                        d = blank_day(ev["round"])
                        k.per_day[day] = d
                    d["went"] = True
                    d["deployed"] = dep
                    d["returned"] = ret
                    d["ore_raw"] = ore_raw
                    d["net"] = ret - dep
                    d["mult_milli"] = (ret * 1000) // dep if dep > 0 else 0
                    k.ore_gained_raw += ore_raw
                    k.sol_returned += ret
                    if d["net"] > 0:
                        k.sol_gained += d["net"]
                    else:
                        k.sol_lost += -d["net"]
                    k.best_mult_milli = max(k.best_mult_milli, d["mult_milli"])
                    deltas[kid] = True
                    if payday is None or d["net"] > payday["net"]:
                        payday = {"id": kid, "net": d["net"], "ore_raw": ore_raw}
                    if d["mult_milli"] >= 2000 and (mult_best is None or d["mult_milli"] > mult_best["mult_milli"]):
                        mult_best = {"id": kid, "mult_milli": d["mult_milli"], "deployed": dep, "returned": ret}
                sit_best = None
                for kid, rec in records.items():
                    if not rec.get("figure"):
                        continue
                    if kid in deltas:
                        continue
                    k = keeper(kid)
                    prior = sorted(dd["deployed"] for dnum, dd in k.per_day.items()
                                   if dnum < day and dd["went"])
                    typical = prior[(len(prior) - 1) // 2] if prior else 0
                    missed = (ev["ore_pool_raw"] * typical) // (win_tile_total + typical) \
                        if (typical > 0 and ev["ore_pool_raw"] > 0 and win_tile_total + typical > 0) else 0
                    d = k.per_day.get(day)
                    if d is None:
                        d = blank_day(ev["round"])
                        k.per_day[day] = d
                    d["went"] = False
                    d["preserved"] = typical
                    d["missed_ore_raw"] = missed
                    k.rounds_sat += 1
                    k.sol_preserved += typical
                    k.missed_ore_raw += missed
                    if sit_best is None or missed > sit_best["missed_ore_raw"]:
                        sit_best = {"id": kid, "missed_ore_raw": missed, "preserved": typical}

                def sline(kind_, text):
                    gazette.append({"day": day, "round": ev["round"], "kind": kind_, "text": text})

                if payday is not None and payday["net"] > 0 and payday["id"] in records:
                    sline("payday",
                          f"{name_of(records[payday['id']])} banked +{fmt_sol(payday['net'])} SOL and "
                          f"{fmt_ore(payday['ore_raw'])} ORE at tile {win_tile}.")
                if mult_best is not None and mult_best["id"] in records:
                    sline("multiplier",
                          f"{name_of(records[mult_best['id']])} turned {fmt_sol(mult_best['deployed'])} SOL into "
                          f"{fmt_sol(mult_best['returned'])} at tile {win_tile} — "
                          f"×{fmt_mult(mult_best['mult_milli'])} on the day.")
                if sit_best is not None and sit_best["missed_ore_raw"] >= 5000000000 and sit_best["id"] in records:
                    pool_mult = (ev["returned_pool_lamports"] * 1000) // win_tile_total if win_tile_total > 0 else 0
                    sline("sit-out",
                          f"{name_of(records[sit_best['id']])} sat the day out — tile {win_tile} paid "
                          f"×{fmt_mult(pool_mult)} and a modelled {fmt_ore(sit_best['missed_ore_raw'])} ORE went unclaimed.")
            elif kind == "motherlode":
                motherlode_by_day.append({"day": day, "tile": ev["tile"],
                                          "amount_ore_atomic": ev["amount_ore_atomic"]})
                champ, champ_sol = None, -1
                for kid, c in current.items():
                    s = c["per_tile"].get(ev["tile"], 0)
                    if s > champ_sol or (s == champ_sol and champ is not None and kid < champ):
                        champ, champ_sol = kid, s
                text = (f"THE GOLDEN CARAVAN — {fmt_ore(ev['amount_ore_atomic'])} "
                        f"ORE fell on tile {ev['tile']}.")
                if champ is not None and champ in records:
                    text += f" {name_of(records[champ])} takes the day of dreams."
                gazette.append({"day": day, "round": ev["round"], "kind": "motherlode", "text": text})


    def top_rival(kid):
        bb = best_rival.get(kid)
        return bb if bb and bb["count"] >= 2 else None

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
                         "won": d["won"], "bestTile": d["best_tile"],
                         "went": d["went"], "deployed": d["deployed"],
                         "returned": d["returned"], "oreRaw": d["ore_raw"],
                         "net": d["net"], "multMilli": d["mult_milli"],
                         "preserved": d["preserved"], "missedOreRaw": d["missed_ore_raw"]})
        best_tiles = []
        order = sorted(range(25), key=lambda t: (-k.per_tile[t], t))
        for t in order:
            if k.per_tile[t] > 0 and len(best_tiles) < 3:
                best_tiles.append({"tile": t, "sol": k.per_tile[t],
                                   "share": (k.per_tile[t] / k.sol) if k.sol > 0 else 0})
        counts = [0] * 25
        for d in k.per_day.values():
            if not d["went"]:
                continue
            for t in d["tiles"]:
                counts[t] += 1
        stalls_worked = []
        for t in sorted(range(25), key=lambda t: (-counts[t], t)):
            if counts[t] > 0 and len(stalls_worked) < 3:
                stalls_worked.append({"tile": t, "rounds": counts[t]})
        keepers_out[kid] = {
            "deploys": k.deploys, "sol": k.sol, "wins": k.wins,
            "daysActive": len(k.days), "perTile": k.per_tile, "topTile": top_tile,
            "winStreak": k.win_streak, "bestWinStreak": k.best_win_streak,
            "days": days, "bestTiles": best_tiles, "rival": top_rival(kid),
            "homeTile": top_tile,
            "holdsHome": top_tile >= 0 and holder_of(top_tile) == kid,
            "totals": {
                "oreGainedRaw": k.ore_gained_raw, "solReturned": k.sol_returned,
                "solGained": k.sol_gained, "solLost": k.sol_lost,
                "roundsSat": k.rounds_sat, "solPreserved": k.sol_preserved,
                "missedOreRaw": k.missed_ore_raw, "bestMultMilli": k.best_mult_milli,
            },
            "stallsWorked": stalls_worked,
        }

    stalls = []
    for t in range(25):
        h = holder_of(t)
        rec = records.get(h) if h else None
        tier = tier_for_lifetime(rec["lifetime_deployed_lamports"]) if rec else 0
        dark = False
        if h and days_closed >= 1:
            hk = keepers[h]
            dd = hk.per_day.get(days_closed)
            dark = len(hk.days) >= 2 and (dd is None or not dd["went"])
        stalls.append({"tile": t, "holder": h, "tier": tier, "dark": dark})

    layout = [None] * 25
    for t in range(25):
        sx, sz = stand_of(t)
        layout[t] = {"tile": t, "slot": t, "x": sx, "z": sz,
                     "faceDeg": face_deg_of(t)}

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
    if all_fails:
        print(f"EXTRACT VERIFICATION FAILED — {len(all_fails)} problem(s):", file=sys.stderr)
        for f_ in all_fails[:25]:
            print(" ", f_, file=sys.stderr)
        sys.exit(1)
    print("EXTRACT VERIFIED — every settlement delta re-splits exactly from the deploy events "
          "against the recorded pools, all rounds.", file=sys.stderr)


if __name__ == "__main__":
    main()
