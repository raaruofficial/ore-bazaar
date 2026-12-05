// Regulars — the viewer's own stall-keepers ("my regulars").
//
// Viewer-local state, exactly the Quarry favourites discipline: they
// live on-device in localStorage on this origin, keyed by the keeper's
// fixture identity, and survive reloads and days. They are never part
// of the fold or any round record — the market would trade identically
// if this module were deleted.
//
// GATE SEAM (Merchant Pass sketch, owner-directed 2026-12-04): the
// FULL merchant report's depth is where a pass gate would sit, and
// regulars capacity is governed by the same single-policy pattern —
// REGULARS_POLICY below is the ONLY place capacity is decided, and
// every surface reads it through canAdd(). In v1 the gate is OPEN:
// freeLimit is Infinity and there is no paywall, price, or lock UI
// anywhere in this build (estate law: money surfaces are real or
// absent, never simulated). A future REAL rail closes over these
// constants without touching the UI.
//
// Storage honesty: if localStorage is unavailable (private mode),
// regulars still work for the session in memory and isPersistent()
// reports false — the module never errors.

export const REGULARS_POLICY = {
  // Number of regulars the free tier holds. Infinity = unlimited in v1.
  freeLimit: Infinity,
  // Merchant Pass seam: full-report depth gate. 'open' in v1 — every
  // keeper's full report is free to read. A real pass would flip this
  // single constant; the report UI reads it, never hard-codes depth.
  reportDepth: 'open'
};

const STORAGE_KEY = 'ore-bazaar-regulars-v1';

export function createRegulars() {
  let ids = [];
  let persistent = true;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) ids = parsed.filter((x) => typeof x === 'string');
    }
  } catch {
    persistent = false;
  }

  function save() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      persistent = false;
    }
  }

  function isRegular(id) { return ids.indexOf(id) !== -1; }
  function canAdd() { return ids.length < REGULARS_POLICY.freeLimit; }

  // Returns true if the keeper is a regular after the toggle.
  function toggle(id) {
    if (!id) return false;
    const at = ids.indexOf(id);
    if (at !== -1) { ids.splice(at, 1); save(); return false; }
    if (!canAdd()) return false; // policy cap — a no-op, never an error
    ids.push(id);
    save();
    return true;
  }

  return {
    isRegular,
    canAdd,
    toggle,
    list: () => ids.slice(),
    isPersistent: () => persistent
  };
}
