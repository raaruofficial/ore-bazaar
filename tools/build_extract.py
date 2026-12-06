#!/usr/bin/env python3
"""Build the ORE BAZAAR v3 playback extract from the census substrate.

An EXTRACT, as always — the raw corpus never ships. Five featured
rounds are selected from the census (deterministic rules below),
reconciled exactly against rounds_v4, and written in the fixture
event format the town fold already speaks, plus one new event kind:

  settlement — the round's payout, per wallet, computed with the
  estate's own model (deploy_stats_2026-12-05.py): a winner's share
  = stake on the winning tile / winning-tile total; SOL back =
  share x the round's RECORDED returned pool; ORE = share x the
  round's ORE pool (rewards_sum_raw + motherlode_raw). Splits use
  largest-remainder integer rounding so per-wallet figures sum
  EXACTLY to the recorded pools. Deploys are recorded fact; the
  per-wallet split of the pools is the model, and the app's fine
  print says so.

Featured-round selection (deterministic, in play order):
  496590  ordinary day, six wallets at x2+ (a lively market)
  497102  motherlode 34.8 ORE with a x4.94 best multiplier
  497121  the sniper day — best multiplier x22.35
  497665  another sniper day — x20.64
  497701  the festival — motherlode 119.8 ORE (newest in the
          WALLET_HISTORY window, so every wallet has a substrate
          lifetime record)
Each was verified reconciled (per-tile sums and distinct-miner
counts equal rounds_v4 exactly) before selection; the build
re-verifies and refuses to write a round that does not reconcile.

Outputs (public/fixtures/):
  rounds/round-<id>.json   fixture-format events + settlement
  miners.json              records for every wallet in the window
  manifest.json            round order, pools, cast, provenance
And tools/extract_report.json — the selection/reconciliation
evidence and the keeper-per-stall table (not shipped).

Playback timing is STAGED (the substrate carries no intra-round
timestamps): deploy events are spread deterministically over a
26 s trading window, seeded by round id. Amounts, tiles, winners
and pools are the round's real record.
"""
import hashlib
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(__file__), "..")
DATA = os.path.expanduser("~/workspace/ore-poller/data")
STATE = os.path.expanduser("~/workspace/ore-poller/state")
OUT_ROUNDS = os.path.join(ROOT, "public", "fixtures", "rounds")
OUT_MINERS = os.path.join(ROOT, "public", "fixtures", "miners.json")
OUT_MANIFEST = os.path.join(ROOT, "public", "fixtures", "manifest.json")
REPORT = os.path.join(ROOT, "tools", "extract_report.json")

FEATURED = [496590, 497102, 497121, 497665, 497701]
TRADE_MS = 26000
CAST_SIZE = 40


def mulberry32(seed):
    a = seed & 0xFFFFFFFF

    def nxt():
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((a ^ (a >> 15)) * (1 | a)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    return nxt


def fnv1a(s):
    h = 0x811C9DC5
    for ch in s.encode():
        h = ((h ^ ch) * 0x01000193) & 0xFFFFFFFF
    return h


def short_handle(addr):
    return addr[:4] + "\u2026" + addr[-4:]


def largest_remainder_split(pool, weights):
    """weights: {id: int stake}. Returns {id: int} summing to pool."""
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
    left = pool - used
    for i in range(left):
        base[frac[i][1]] += 1
    return base


def load_round_ctx():
    ctx = {}
    with open(os.path.join(DATA, "rounds_v4.jsonl")) as f:
        for line in f:
            try:
                r = json.loads(line)
            except Exception:
                continue
            if r["round"] in FEATURED:
                ctx[r["round"]] = r
    missing = [r for r in FEATURED if r not in ctx]
    if missing:
        sys.exit(f"rounds_v4 missing featured rounds: {missing}")
    return ctx


def load_miners():
    """Stream miners_v4 once; keep featured rounds' rows + each
    wallet's freshest lifetime counter."""
    want = set(FEATURED)
    rows = {r: {} for r in FEATURED}       # rid -> {wallet: vec}
    lifetime = {}                          # wallet -> (round, lifetime_lamports, rewards_ore_raw)
    key = '"round_id":'
    with open(os.path.join(DATA, "miners_v4.jsonl")) as f:
        for line in f:
            i = line.find(key)
            if i < 0:
                continue
            j = i + len(key)
            k = j
            while k < len(line) and line[k].isdigit():
                k += 1
            rid = int(line[j:k])
            if rid not in want:
                continue
            d = json.loads(line)
            rows[rid][d["authority"]] = d["deployed_lamports"]
            prev = lifetime.get(d["authority"])
            if prev is None or rid > prev[0]:
                lifetime[d["authority"]] = (rid, d["lifetime_deployed_lamports"],
                                            d["rewards_ore_raw"])
    return rows, lifetime


def load_substrate():
    files = sorted(f for f in os.listdir(STATE) if f.startswith("WALLET_HISTORY_"))
    path = os.path.join(STATE, files[-1])
    sub = {}
    with open(path) as f:
        for line in f:
            d = json.loads(line)
            sub[d["wallet"]] = d
    ranked = sorted(sub.keys(), key=lambda w: (-sub[w]["chain_lifetime_deployed_sol"], w))
    rank = {w: i + 1 for i, w in enumerate(ranked)}
    return sub, rank, os.path.basename(path)


def reconcile(rid, ctx, rows):
    r = ctx[rid]
    tile_sums = [0] * 25
    per_tile_miners = [0] * 25
    for vec in rows.values():
        for t in range(25):
            tile_sums[t] += vec[t]
            if vec[t] > 0:
                per_tile_miners[t] += 1
    return tile_sums == r["deployed_lamports"] and per_tile_miners == r["miners_per_tile"]


def main():
    ctx = load_round_ctx()
    rows_by_round, lifetime = load_miners()
    sub, rank, sub_file = load_substrate()

    report = {"featured": [], "selection_note": "fixed list; see module docstring"}

    # ---- per-round deltas (the estate model, exact integer splits)
    rounds_data = {}
    window_tile_sol = {}   # tile -> {wallet: lamports} across the window
    window_sol = {}        # wallet -> lamports across the window
    for rid in FEATURED:
        r = ctx[rid]
        rows = rows_by_round[rid]
        if not reconcile(rid, ctx, rows):
            sys.exit(f"round {rid} does NOT reconcile against rounds_v4 — refusing to build")
        winner = r["winner"]
        win_total = r["deployed_lamports"][winner]
        ret_pool = int(r["total_returned_sol_lamports"])
        ore_pool = int(r["rewards_sum_raw"]) + int(r.get("motherlode_raw", 0))
        win_stakes = {w: vec[winner] for w, vec in rows.items() if vec[winner] > 0}
        returned = largest_remainder_split(ret_pool, win_stakes)
        ore = largest_remainder_split(ore_pool, win_stakes)
        assert sum(returned.values()) == ret_pool
        assert sum(ore.values()) == ore_pool
        deltas = {}
        for w, vec in rows.items():
            dep = sum(vec)
            deltas[w] = {
                "deployed": dep,
                "returned": returned.get(w, 0),
                "ore_raw": ore.get(w, 0),
                "per_tile": vec,
            }
            window_sol[w] = window_sol.get(w, 0) + dep
            for t in range(25):
                if vec[t] > 0:
                    window_tile_sol.setdefault(t, {})
                    window_tile_sol[t][w] = window_tile_sol[t].get(w, 0) + vec[t]
        rounds_data[rid] = {
            "ctx": r, "rows": rows, "deltas": deltas,
            "ret_pool": ret_pool, "ore_pool": ore_pool,
        }
        best_mult = 0.0
        best_w = None
        for w, d in deltas.items():
            if d["deployed"] > 0:
                m = d["returned"] / d["deployed"]
                if m > best_mult:
                    best_mult, best_w = m, w
        report["featured"].append({
            "round": rid, "winner": winner, "miners": len(rows),
            "total_deployed_lamports": int(r["total_deployed_sol"] * 1e9),
            "returned_pool_lamports": ret_pool,
            "ore_pool_raw": ore_pool,
            "motherlode_ore": r.get("motherlode_raw", 0) / 1e11,
            "best_multiplier": round(best_mult, 2), "best_multiplier_wallet": best_w,
            "reconciled": True,
        })

    # ---- keepers: tile dominance over the window.
    # Dominance = EXCESS: lamports on the tile minus the wallet's
    # own flat baseline (their window total / 25). Raw most-deployed
    # is captured by the biggest flat spreader on all 25 tiles (one
    # wallet deploys more per tile than any specialist while
    # favouring nothing) — a flat book leans nowhere and keeps no
    # stall. The excess rule yields FIVE houses in this window; a
    # keeper may hold several pitches. That concentration is the
    # census's own structure (see DEPLOY_STATS section 12), not a
    # defect of the rule — the report names it plainly.
    def excess(w, t):
        return window_tile_sol.get(t, {}).get(w, 0) - window_sol.get(w, 0) / 25

    keepers = {}
    keeper_stats = {}
    for t in range(25):
        ts = window_tile_sol.get(t)
        if not ts:
            keepers[t] = None
            continue
        best = sorted(ts.keys(), key=lambda w: (-excess(w, t), -ts[w], w))[0]
        keepers[t] = best
        keeper_stats[str(t)] = {
            "keeper": best,
            "window_sol_on_tile": ts[best] / 1e9,
            "excess_sol": excess(best, t) / 1e9,
        }
    report["keepers"] = keeper_stats
    from collections import Counter
    report["houses"] = {w: n for w, n in Counter(keepers.values()).most_common() if w}

    # ---- cast: keepers + top window deployers + per-round story wallets
    cast = []
    seen = set()

    def add_cast(w):
        if w and w not in seen:
            seen.add(w)
            cast.append(w)

    for t in range(25):
        add_cast(keepers[t])
    # story wallets: best multiplier + biggest net loser per round
    for rid in FEATURED:
        d = rounds_data[rid]["deltas"]
        win = sorted(((w, v["returned"] / v["deployed"]) for w, v in d.items() if v["deployed"] > 0),
                     key=lambda x: (-x[1], x[0]))
        if win:
            add_cast(win[0][0])
        lose = sorted(((w, v["returned"] - v["deployed"]) for w, v in d.items()),
                      key=lambda x: (x[1], x[0]))
        if lose:
            add_cast(lose[0][0])
    for w, _ in sorted(window_sol.items(), key=lambda kv: (-kv[1], kv[0])):
        if len(cast) >= CAST_SIZE:
            break
        add_cast(w)
    cast_set = set(cast)
    report["cast_size"] = len(cast)
    sat_counts = {}
    for rid in FEATURED:
        sat = [w for w in cast if rounds_data[rid]["deltas"].get(w, {}).get("deployed", 0) == 0]
        sat_counts[str(rid)] = len(sat)
    report["cast_sitters_per_round"] = sat_counts

    # ---- records for every wallet in the window
    all_wallets = set()
    for rid in FEATURED:
        all_wallets.update(rows_by_round[rid].keys())

    def record_for(w):
        life = lifetime.get(w)
        s = sub.get(w)
        # Lifetime deployed: the substrate's chain counter is the
        # estate's verified figure (the miners_v4 per-row counter is
        # populated for only a minority of wallets — 59 of 242 here);
        # fall back to the freshest miners_v4 counter, else null.
        life_lamp = None
        if s:
            life_lamp = int(round(s["chain_lifetime_deployed_sol"] * 1e9))
        elif life:
            life_lamp = life[1] or None
        return {
            "id": w,
            "handle": short_handle(w),
            "skr": False,
            "livery_seed": fnv1a(w),
            "lifetime_deployed_lamports": life_lamp,
            "lifetime_rewards_ore_atomic": (int(round(s["modelled_ore_won"] * 1e11)) if s else None),
            "global_rank": rank.get(w),
            "figure": w in cast_set,
        }

    records = {w: record_for(w) for w in sorted(all_wallets)}

    # ---- write round files (fixture format + settlement event)
    os.makedirs(OUT_ROUNDS, exist_ok=True)
    for old in os.listdir(OUT_ROUNDS):
        os.remove(os.path.join(OUT_ROUNDS, old))
    names = []
    for rid in FEATURED:
        rd = rounds_data[rid]
        r = rd["ctx"]
        rows = rd["rows"]
        winner = r["winner"]
        # cast figures for this round: the whole cast (sitters are
        # present — standing in the street is their result) plus any
        # guest with a figure flag is already in cast by construction
        roster = [records[w] for w in cast]
        events = []
        seq = 0
        events.append({
            "v": 1, "kind": "round_open", "round": rid, "t": 0, "seq": seq,
            "opens_at": r["collected_at"],
            "miners": roster,
        })
        seq += 1
        pairs = []
        for w, vec in rows.items():
            for t in range(25):
                if vec[t] > 0:
                    pairs.append((w, t, vec[t]))
        rnd = mulberry32(rid)
        order = list(range(len(pairs)))
        for i in range(len(order) - 1, 0, -1):
            j = int(rnd() * (i + 1))
            order[i], order[j] = order[j], order[i]
        n = len(pairs)
        staged = []
        for pos, idx in enumerate(order):
            w, t, amt = pairs[idx]
            tt = 400 + int(pos * (TRADE_MS - 900) / max(1, n))
            staged.append((tt, w, t, amt))
        staged.sort(key=lambda x: x[0])
        running = {}
        for tt, w, t, amt in staged:
            running[w] = running.get(w, 0) + amt
            events.append({
                "v": 1, "kind": "deploy", "round": rid, "t": tt, "seq": seq,
                "miner": w, "tile": t, "amount_lamports": amt,
                "miner_round_total_lamports": running[w],
            })
            seq += 1
        total_dep = sum(sum(v) for v in rows.values())
        assert total_dep == sum(r["deployed_lamports"])
        events.append({
            "v": 1, "kind": "round_close", "round": rid, "t": TRADE_MS, "seq": seq,
            "winning_tile": winner,
            "total_deployed_lamports": total_dep,
            "winner_count": len([1 for vec in rows.values() if vec[winner] > 0]),
            "winning_tile_lamports": r["deployed_lamports"][winner],
            "total_returned_lamports": rd["ret_pool"],
            "ore_pool_raw": rd["ore_pool"],
            "vaulted_lamports": int(r["total_vaulted_lamports"]),
        })
        seq += 1
        if r.get("motherlode_raw", 0) > 0:
            events.append({
                "v": 1, "kind": "motherlode", "round": rid, "t": TRADE_MS + 400, "seq": seq,
                "tile": winner, "amount_ore_atomic": int(r["motherlode_raw"]),
            })
            seq += 1
        events.append({
            "v": 1, "kind": "settlement", "round": rid, "t": TRADE_MS + 800, "seq": seq,
            "winning_tile": winner,
            "returned_pool_lamports": rd["ret_pool"],
            "ore_pool_raw": rd["ore_pool"],
            "deltas": {w: [d["deployed"], d["returned"], d["ore_raw"]]
                       for w, d in sorted(rd["deltas"].items())},
        })
        name = f"round-{rid}.json"
        names.append(name)
        with open(os.path.join(OUT_ROUNDS, name), "w") as f:
            json.dump(events, f, separators=(",", ":"))

    with open(OUT_MINERS, "w") as f:
        json.dump([records[w] for w in sorted(records)], f, separators=(",", ":"))

    manifest = {
        "version": 3,
        "rounds": names,
        "round_ids": FEATURED,
        "cast": cast,
        "keepers": {str(t): keepers[t] for t in range(25)},
        "source": {
            "substrate": sub_file,
            "rounds": "ore-poller/data/rounds_v4.jsonl + miners_v4.jsonl (featured rounds only)",
            "model": "pro-rata split of recorded pools (deploy_stats_2026-12-05.py); largest-remainder exact",
            "timing": "staged playback (no intra-round timestamps in substrate)",
        },
    }
    with open(OUT_MANIFEST, "w") as f:
        json.dump(manifest, f, indent=1)

    # keeper lifetime spread (for tier thresholds)
    life_sols = sorted(
        (records[keepers[t]]["lifetime_deployed_lamports"] or 0) / 1e9
        for t in range(25) if keepers[t]
    )
    report["keeper_chain_lifetime_sol"] = [round(x, 1) for x in life_sols]
    with open(REPORT, "w") as f:
        json.dump(report, f, indent=1)
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
