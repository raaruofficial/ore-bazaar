# ORE BAZAAR — Canon

The town square of the ORE ecosystem. Vehicle = RECOGNITION: ORE miners are
invisible to each other today (a leaderboard of truncated addresses); the
Bazaar turns real miners into known stall-keepers in a living market town.
Fuel = real ORE round data. Built in-house on the ORE Quarry's proven
engineering (deterministic fold, Three.js scene discipline, quality
governor). v1/v2 played a 24-miner fixture cast over 5 fixture rounds;
v3 plays a real census extract — see "The stall economy" below, which
supersedes the fixture framing wherever they differ.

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
- Identity is the soul: every keeper is their name, everywhere — a .skr
  handle where the record carries one; for census wallets (v3) their
  short address, exactly as recorded, never a decorated invention.

## The slice (v1 — one market day)

- **The plaza.** 25 stalls; the 25 tiles ARE the prime pitches. Stall kit
  from combinable pieces (frame, counter, awning, crate stacks, banner,
  lantern string, till). Tier from the stall HOLDER's real fixture lifetime
  deployed (2.5 / 4.5 / 6.5 SOL → tiers 1/2/3):
  lean-to → awning → lanterns+banner → shopfront. The holder of a pitch is
  the keeper with the most in-loop SOL on it (ties: lower id). Sim City
  placement law: keepers stand at their stalls ~1:1, distributed, not
  clustered; the un-deployed wait at the gate.

## The town plan (v4 — owner direction 2026-12-05 21:32 PST: THE TOWN IS THE BOARD)

> Supersedes the v2 plan below it in this section's history (v2:
> composed street + plaza circle, earned placement — retired).
> Owner, verbatim: "the Bazaar itself can be integrated inside of
> the normal tile layout… Like quadrants sequentially."

- **The town is the board.** The Bazaar is laid out as the same 5×5
  plot grid the Quarry pit uses: the stall for tile N stands on plot
  N, at the same relative position tile N occupies on the board —
  row-major from the north-west corner, exactly the Quarry's
  `tileCenter` mapping (tile 0 NW, tile 24 SE, tile 12 centre).
  `src/layout.js` is the ONE layout source: plot pitch 5.0, plot
  slab 3.4, the 1.6 gaps between slabs are the STREETS, and the
  board slab extends half a street past the outer plots (half-extent
  13.3) so a perimeter street of the same width rings the board.
  A player who knows the pit can read the town, and vice versa —
  the two apps are two views of one place.
- **Quadrants.** The grid's natural grouping is worn on the ground:
  the four 2×2 corner quadrants (NW/NE/SW/SE) carry distinct cobble
  tints on their plot slabs and the centre cross (middle row +
  middle column) wears civic cream — "which quadrant is hot" is a
  readable sentence in both apps. Every stall fronts the grid
  street between it and the centre (dominant axis; exact diagonals
  on the diagonal tiles), so fronts, signs and visitors always
  address a street, never another plot. Connected fronts are
  proven against the grid streets (`__bazaar.pathsCheck()`, 25/25).
- **The centre.** The bell stands ON the centre plot (12), sharing
  it with tile 12's stall: the monument takes the plot's north
  side, the stall its south side, fronting the centre street where
  the town gathers. Sitters and the dawn cast wait at the bell —
  two square rings of street around the centre plot — in plain
  sight at the board's middle, not at a detached plaza. The
  Golden Caravan enters through the gate, loops the bell plot
  once on its streets, and leaves the way it came.
- **Placement is the board.** Earned placement is RETIRED as
  geography: a pitch's place is its tile, full stop. A keeper's
  record still dresses their stall (tier, garland, gold) exactly
  as before — prominence reads through dressing, never position.
  The fold's pitch ASSIGNMENTS (who holds which tile) are
  untouched, and the recount mirrors the identity layout exactly.
- **The world (owner art direction 2026-12-05 21:39 PST).** The
  ORE world is a MOUNTAIN-CITY in the Erebor register: the board
  is the city's INNER CORE, set on a carved stone dais, and around
  and behind it the city rises — a flat-shaded massif wrapping the
  back and sides, terraced stone levels climbing its face carrying
  halls and forge houses, a great hall crowning the top terrace,
  banners on the terrace fronts, glowing ore veins and gold
  crystal clusters in the rock, timber-framed mine mouths with a
  headframe and scaffold at the mountain's feet, and a monumental
  stone gate (gold-trimmed lintel, house banners) over the south
  approach. READABILITY IS LAW: the city is atmosphere at the
  edges and behind — it never competes with plots, signs,
  medallions, popups or the winner glow (markings proof holds at
  25/25 inside the new setting). The phases light the city too:
  hall windows ride the shared window material, forge windows and
  ore veins carry their own glow that rises as the lamps come up,
  so the forges carry the night. Cost discipline: no new textures
  (every map already shipped in v3), shared materials throughout,
  no shadow casting from the backdrop — roughly a hundred extra
  trivial draws against a scene already drawing several hundred.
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

## The stall economy (v3 — owner direction 2026-12-05 12:45–12:48 PST)

The owner asked what a stall IS ("is a stall representative of a tile or
how do we frame that, it's kind of half baked") and for SimCity 5 result
popups per individual. The framing, settled here:

- **A STALL IS A TILE WITH A KEEPER.** The 25 stalls are the board's 25
  tiles. Each is kept by the miner who dominates that tile over the
  featured window. Dominance = **excess**: SOL on the tile minus the
  wallet's own flat baseline (their window total / 25). Raw
  most-deployed was tested and rejected on the data: one flat spreader
  (1.2 SOL/round over all 25 tiles) out-deploys every specialist on
  every tile while favouring nothing — a book that leans nowhere keeps
  no stall. A keeper may hold several pitches: the window yields **five
  houses** (FBqh… 10 pitches, AziK… 5, YwSu… 5, 55nF… 3, 5pBj… 2). That
  concentration is the census's own structure (DEPLOY_STATS §12: a few
  automated strategies run most of the field), printed here plainly
  rather than dressed into a fictional 25-keeper town.
- **GOING TO A STALL = deploying on that tile in a round. NOT GOING =
  sitting the round out.** Both have a result, read per individual.
- **THE STALL PAYS OUT AT RESOLUTION.** The winning tile's stall pays
  its visitors from the round's recorded pools; losing visitors lose
  their stake; sitters keep their SOL and gain nothing. No invented
  economy: every number is the round's real per-wallet delta.
- **The data is real now.** v3 replaces the fixture cast/rounds with an
  EXTRACT of the census substrate (`tools/build_extract.py`): five
  recorded rounds (496590, 497102, 497121, 497665, 497701 — an ordinary
  day, a 34.8-ORE motherlode, the ×22.3 sniper day, a ×20.6 day, and
  the 119.8-ORE festival), each reconciliation-gated against rounds_v4
  before selection. 242 wallets, a 40-figure cast (the five houses +
  the window's story wallets + top deployers). The raw corpus never
  ships — an extract, as always.
- **Fact vs model, labelled everywhere it matters.** SOL deployed is
  recorded fact. SOL returned and ORE won are the estate's pro-rata
  model (`deploy_stats_2026-12-05.py`: share = winning-tile stake /
  winning-tile total, applied to the round's recorded pools), split by
  largest-remainder so per-wallet figures sum EXACTLY to the recorded
  pools — recounted from first principles in `tools/recount.py`.
  Intra-round timing is STAGED playback (the substrate carries no
  intra-round timestamps) and the fine print says so. These miners
  hold no .skr names; figures and signs carry short wallet addresses,
  never invented names.
- **Popups (SimCity 5 language).** At the bell, over each cast
  visitor's figure: gold chip +N.NN ORE, green +N.NNNN SOL gained /
  rose −N.NNNN SOL lost, and a ×N.N multiplier badge when the day
  paid ≥2× the stake — rise-and-fade with a scale pop, capped at 20
  concurrent (multipliers first, regulars and the open profile
  pinned). The winning stall gets its own payout chip. **Sitters get
  no chip — absence at the stall is the signal**; their record shows
  the held result: SOL preserved (their typical stake — the lower
  median of their prior traded days in the window) and ORE missed
  (MODELLED on that stake at the day's pro-rata rate, labelled
  modelled wherever it appears).
- **Per-individual scorekeeping.** Every profile carries the three
  numbers per day and for the window (ORE gained / SOL gained / SOL
  lost), the went/sat-out record (rounds worked per stall, days sat
  out, SOL preserved, best multiplier). The gazette gains money lines
  from the same deltas: biggest payday, biggest multiplier, costliest
  sit-out. Gazette editorial caps were re-derived for a ~150-winner
  field: streak lines take a 3+ day run, at most three per day; dark
  lines print for stall HOLDERS only.
- **Clear markings (owner, 12:46).** EVERY stall, every tier, carries
  a sign board on poles over its front: TILE number large, keeper's
  name under it — finish scales with tier, presence never does. A
  gold-ringed number medallion floats above every stall so the tile
  number reads at the DEFAULT town framing. At settlement the winning
  stall's marking lights up (sign emissive + medallion swell) in step
  with the popups. The capture set includes the default framing and
  the delivery report states how many of the 25 numbers read there.
- **Connected ground (owner, 12:48).** Stall placement and paths come
  from ONE layout source: `src/paths.js` derives each stall's dirt
  apron from its slot in the same placement table that positions the
  stall — from the stall's front along its facing to the first
  circulation surface (plaza, ring road, street, lanes). A stall
  cannot land where the paths don't reach. The rig asserts 25/25
  fronts connected from the live placement (`__bazaar.pathsCheck()`)
  and the capture set includes a high-angle frame.
- **Tier thresholds rescaled to the chain**: stall tier now reads the
  holder's CHAIN lifetime deployed from the substrate (250 / 1,500 /
  10,000 SOL) — the five houses land at tiers 1/2/2/3/3, dressing
  10/10/5 stalls. (The miners_v4 per-row lifetime counter is populated
  for only a minority of wallets; the substrate's chain counter is the
  record of truth and the builder says so in its source.)

## Proof — v4 board integration (2026-12-05, grade ceiling EMULATION-PROVEN)

- **Recount EXACT, unchanged**: the v4 layout pass moved geography
  only — keeper rule (greatest excess), popup/tally/Gazette/sitter
  models and every number stand. `tools/rig.mjs dump` →
  `tools/recount.py` → `tools/compare.py`: **RECOUNT MATCH — 242
  keepers, 25 stalls, 40 gazette lines, 5 days**, JS fold == Python
  recount, exact, with the layout dump now the identity grid.
- **Spatial proof** (`tools/rig-grid.mjs`, state reads against the
  live page, captures in `bazaar-shots-v4-2026-12-05/`):
  (a) every stall stands in grid cell N — in-plot **25/25**,
  at-centre 24/25 with tile 12 in-plot on its plot's south side by
  design (it shares the plot with the bell);
  (b) markings — 25/25 built, 25/25 medallions projecting inside
  the default frame AND the high frame, and at the high framing
  the medallions' screen order matches the grid's row-major order
  (rows climb north→south, columns order west→east); both frames
  counted by eye as well: 25 numbered medallions in grid order;
  (c) connected fronts **25/25** against the grid streets;
  (d) the known day-3 settlement (round 497121): winner tile 3,
  the win glow lit on plot 3 (sign emissive 0.96–0.98 across
  runs — it pulses), the popup-chip
  anchor projecting over plot 3 (the NE quadrant, x +5 / z −10) —
  and the settlement frame shows the gold burst over that plot;
  (e) side-by-side: the Quarry pit's default framing beside the
  town's — same 5×5 board, same orientation, two views of one
  place. (The live Quarry page stayed blank in the headless shell
  all night, so the pit frame is the Quarry's own shipped build
  served locally in the same 540×960 frame, in its fixture
  fallback — board, tile order and framing are the shipped
  default.)
- **City captures**: the default trading frame reads mountain-city
  with the board as its glowing heart (terraced halls over the
  north face, gate on the approach, veins in the west ridge), and
  the night frame is carried by forge glow, hall windows and
  terrace lanterns while the medallions stay readable 25/25.
- **Rig conditions (named honestly)**: the shared box ran at load
  10–17 on a 1.5-CPU cell the whole night (other lanes live), so
  SwiftShader frames took seconds each and single captures took
  minutes; the v3 mechanisms suite's interaction cases (tap/drag
  choreography measured against walking figures) could not
  complete in that environment — its state-grade cases were
  re-proven here (markings + glow = M15's substance, paths = M16)
  and the full suite re-run is owed when the box is quiet. The v3
  build, re-run through the same probes, degraded identically —
  the slowness is the box, not the build.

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
