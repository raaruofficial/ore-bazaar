# ORE BAZAAR — Canon

The town square of the ORE ecosystem. Vehicle = RECOGNITION: ORE miners are
invisible to each other today (a leaderboard of truncated addresses); the
Bazaar turns real miners into known stall-keepers in a living market town.
Fuel = real ORE round data. Built in-house on the ORE Quarry's proven
engineering (deterministic fold, mulberry32 seed 20261204, same 24-miner cast
and 5 fixture rounds, Three.js scene discipline, quality governor).

Owner delegation 2026-12-04 23:07 PST: "Build it out how you think is best
need to make something super sticky — I trust your judgment don't fail."
Name accepted + repo ordered 23:09. Merchant reports tied in 23:10.

## Estate law (binds throughout)

- NO fake money. The only money in scene is the real SOL/ORE in the rounds.
- Real data or absent — never invented numbers. Fields the fixtures don't
  carry are omitted with the reason printed (the card's fine print).
- Ambient-first: a window, not a chore. No dailies, no fail state, no grind,
  no notifications, no streak counters, no fake rewards. Stickiness comes
  from place + people + story: the town persists across days, regulars are
  yours, the gazette gives a reason to return, and the same cast recurs
  until you KNOW them.
- .skr identity is the soul: every keeper is their handle, everywhere.

## The slice (v1 — one market day)

- **The plaza.** 25 stalls; the 25 tiles ARE the prime pitches. Stall kit
  from combinable pieces (frame, counter, awning, crate stacks, banner,
  lantern string, till). Tier from the stall HOLDER's real fixture lifetime
  deployed (2.5 / 4.5 / 6.5 SOL → tiers 1/2/3):
  lean-to → awning → lanterns+banner → shopfront. The holder of a pitch is
  the keeper with the most in-loop SOL on it (ties: lower id). Sim City
  placement law: keepers stand at their stalls ~1:1, distributed, not
  clustered; the un-deployed wait at the gate.

## The town plan (v2 — owner verdict 2026-12-05: the grid was generic)

- **Composition.** The flat 5×5 grid is dead. A MAIN STREET runs from the
  south gate to a central PLAZA CIRCLE kept clear as negative space; the
  BELL TOWER stands at the circle's heart, fountain at its base — the
  anchor and the default camera's focal point. Stalls line the street,
  ring the circle, and fill west/east/back lanes with real walking space.
  Height composes: lean-tos low toward the south, shopfronts and houses
  rising to the north. Districts dress only: lanterns + bunting west
  (food row), crates + barrels east (goods row), flowers civic.
- **Earned placement.** Slots are listed in prominence order in
  `src/layout.js` (SLOT_TABLE — the single source of truth). Pitches are
  dealt to slots by the holder's fixture lifetime record — the same
  record that sets tiers — descending, ties by lower tile, un-held = 0.
  Champions' row (circle mouth + ring) reads at a glance. Per-tile face
  jitter is deterministic: `((tile*29)%7)-3` degrees. Placement is
  recomputed from the fold and mirrored exactly by the recount
  (`layout` key in the dump). The fold's pitch ASSIGNMENTS (who holds
  which tile) are unchanged from v1 — only the geography moved.
- **Art direction.** Stardew-warm, one palette table (`src/palette.js`)
  for every material and the UI chrome (cream / ink / honey). Golden-hour
  key light by default; phases lean dawn rose-gold → warm late-morning →
  amber settlement → lantern dusk → indigo night with warm pools. Shapes
  are chunky-cute: squat wide stalls, overhanging roofs, rounded edges,
  tapered posts, blob-canopy trees.
- **Textures (owner directive 2026-12-05: "everything real textures").**
  Every surface class wears a real CC0 map (ambientCG, `public/textures/`):
  Wood062, Ground031, Rock037, MetalPlates013 (the Quarry set) +
  PavingStones128 (cobble), Grass001, Plaster001, RoofingTiles012A
  (the red clay set — 013A is charcoal slate; verified per-pixel),
  Fabric030 (weave — awnings, livery, crowd coats), Ground106 (foliage).
  Vertex/palette tint goes ON TOP of textures, never instead of them.
  The Seeker framework's no-external-textures default is relaxed for
  this build by the owner's direct word — the same situational ruling
  he gave the Quarry world.
- **Mechanisms (hardened to the Quarry snap standard).** One unified
  pointer system owns all gestures (tap = pointer-up ≤10px ≤600ms;
  pinch is the app's, page zoom locked out); desired-state damped
  camera (overshoot impossible) with distance-aware focus bias,
  drag-detaches-snap, tap-away preserves user zoom, double-tap-empty
  goes home. ONE selection mechanism (scene taps, board rows, regulars,
  gazette mentions) whose state survives tabs, phases and camera moves.
  The day runs on a TRANSPORT state machine (play/pause/speed/scrub/
  skip-to-settlement): every position is produced by the same fold
  (`foldTo`), so seeked and played towns are identical at equal event
  offsets. Resize/orientation keeps framing and selection; tab-hidden
  freezes and return rebuilds from the fold. Governor stages shed
  dressing (tags, particles, shadows) but never a mechanism.
- **The day cycle (the signature).** Each round is one market day:
  DAWN (shutters up, porters haul crates, quiet) → TRADING (crowd density
  scales with the round's keepers + SOL in motion) → SETTLEMENT (the bell;
  the winning stall erupts — coin shower into its till, crowd converges)
  → DUSK (lanterns light) → NIGHT (the Night Market beat) → next dawn.
  The motherlode round is a FESTIVAL: the Golden Caravan rides in and the
  winning stall takes the day of dreams.
- **The gazette (the stickiness engine).** A panel that auto-writes the
  town's story from the fold at each bell: the day's champion, tile and
  keeper streaks, dark stalls and returns, the motherlode chronicle, and
  rivalries. EVERY line is fold-true and recount-checked; the gazette
  prints no rumours.
  - Rivalry rule: two keepers who have BOTH stood on the winning pitch on
    ≥2 different days have a contest. A crossed pair prints only if it is
    the headline rivalry of at least one keeper (top-contest rule), at
    most two per day, mutual first. (Two earlier rules failed honestly:
    "3 shared pitches of any kind" fired ~180 lines; uncapped in-the-money
    pairs fired 39 with a dozen near-identical lines on the crowded day.
    Final count on the fixtures: 22 lines, 5 days.)
- **Merchant reports.** Every keeper's full report, HAUNT-dossier style,
  from the same fold: day-by-day table, best pitches with shares, form
  (current/best streak, days taken), chief rival, tile fingerprint,
  lifetime record. Reachable from the merchant card ("Full merchant
  report"), and from ▤ buttons on board and regulars rows — one selection
  mechanism (`selectKeeper`) for canvas taps, rows, and chips alike.
- **Regulars.** Favourites by the Quarry pattern: device-local, free, gold
  ring at the plaza, a beacon on their first deploy of a round, and their
  gazette lines lead the panel under "Your regulars".

## Seams (deliberate, named)

- **REGULARS_POLICY** (`src/regulars.js`): `freeLimit: Infinity`,
  `reportDepth: 'open'`. The Merchant Pass gate seam — report depth is
  where a real pass would sit. Open and free in v1; NO fake paywall.
- **Live feed**: fixtures load through `loadFixtureRound(fetchJson, name)`
  — the same contract seam as the Quarry's; a live round source drops in
  without touching the fold, the town, or the scene.
- **Capture mode** (`?cap`): the ambient loop does not start; the rig
  drives `__bazaar.capSeek(name, offsetMs)` — a fresh fold of the whole
  history with the target day seeked to an exact event-time offset.
  Normal visitors never see this path.

## Proof (2026-12-04, grade ceiling EMULATION-PROVEN)

- **Determinism**: `tools/recount.py` (independent Python implementation
  of every rule, merchant-report figures included) vs the JS fold via
  `tools/rig.mjs dump` → `tools/compare.py`: **RECOUNT MATCH — 24 keepers,
  25 stalls, 22 gazette lines, 5 days, exact.**
- **Capture matrix**: `bazaar-shots-2026-12-04/` — 13 frames (dawn,
  trading, settlement, dusk, night market, gazette day 1, festival
  settlement, festival caravan at route f=0.379, merchant card, merchant
  report detail, board, regulars, gazette full), every frame reviewed to
  the last. Disclosed technique: cap mode + capSeek; dusk/night stills
  set the lighting phase directly. The unattended day loop
  (dawn→trading→settlement→dusk→night) was separately observed end to
  end in a live playback probe.
- **Live**: GitHub Pages via `.github/workflows/pages.yml` (the Quarry's
  workflow shape); served bundle hash verified at the live URL.

## Proof — v2 overhaul (2026-12-05, grade ceiling EMULATION-PROVEN)

- **Determinism, extended**: the recount now mirrors the earned-placement
  rule (SLOT_TABLE + lifetime ranking + jitter) and the dump carries a
  `layout` key: **RECOUNT MATCH exact on the shipped build** — the fold,
  the figures, AND the geography.
- **Capture matrix**: `bazaar-shots-2026-12-05/` — the full v1 matrix
  re-shot on the new plan (dawn/trading/settlement/dusk/night/gazette/
  festival settlement/caravan/report/board/regulars) + two close
  framings (13 focus, 14 wheel-zoom detail) where paving, roof tile,
  awning weave and wood read individually. Every frame reviewed to the
  last frame. Before/after pair: 2026-12-04 vs 2026-12-05 `02-trading`.
- **Mechanisms matrix**: `tools/rig.mjs mech` — 18 named cases (M1,
  M2a–c, M3–M13) with instrumented CDP input and live state probes:
  **18/18 PASS** on the shipped build (`mech-results.json` beside the
  frames). Headlines: played fold == seeked fold byte-identical at the
  same offset (M8); visibility freeze is transport state, proven under
  pumped frames (M11); every mechanism works at governor stage 2 (M12).
- **Live**: commit `df2c821`; served bundle `index-CAPy1zAN.js` md5
  `d512dc05e60e1ceb8814d026800092e2` verified byte-identical at
  https://raaruofficial.github.io/ore-bazaar/ ; dist 2.0 MB total.

## Honest debits

- Fixtures only. No live-chain calls; the census poller is untouched.
- Night Market is a lighting phase (indigo + lantern pools), not a
  separate ghost-stall treatment.
- The caravan cart is small at plaza framing in stills (its sparkle trail
  and the entry frame carry it; it reads in motion).
- The whole-town default framing is a deliberate one-glance read:
  figures and tags are small at that distance (the dawn queue now
  forms in two spaced files — the v1 tag blob is gone); the snap
  camera is the inspection path.
- At plaza framing the stall pads' heat tint and the ring road read
  more than individual stall dressing; the kit's detail is a
  near-framing pleasure (frames 13/14), not a plaza-distance one.
- Device feel (real finger, real GPU) is unproven — emulation only,
  like the Quarry before its device sitting. The Seeker sitting now
  also carries the v2 transport + stage-2 governor checks.
