// THE PALETTE — one disciplined Stardew-warm table for every
// material in the town (owner art direction 2026-12-05: cozy,
// storybook, no saturated primaries, no grey-flat surfaces).
// Materials are real textures (textures.js) TINTED from this table;
// the UI chrome in style.css wears the same values as CSS hex.

export const PAL = {
  cream: 0xf3e5c8,      // plaster cream
  creamDark: 0xe4d0a8,
  terracotta: 0xc96f4a, // roofs
  terraDark: 0xa85638,
  sage: 0x8fae6b,
  moss: 0x6d8f57,
  honey: 0xb98a52,      // wood tint
  honeyDark: 0x8a6238,
  rose: 0xd9a08e,       // dusty rose accent
  butter: 0xeec95f,
  gold: 0xe8b33d,       // the estate gold — selection, garlands
  ink: 0x3a2a1a,
  grass: 0x86a860,
  dirtPath: 0xb08d5f,
  cobble: 0xcfc0a4,
  stone: 0x9a8d76,
  water: 0x7fb5a8,
  nightWater: 0x3d6a72
};

// Keeper livery colours, re-dressed warm (the Quarry palette was
// saturated primaries; these are their Stardew cousins). Index is
// chosen by the same livery_seed draw as before — only the table
// changed, which is presentation, not data.
export const LIVERY_PALETTE = [
  0xc96a4a, 0xeec95f, 0x7fae8e, 0x7d9dbd,
  0xa58bc0, 0xdd94a8, 0x8fae6b, 0xda8a64,
  0x5d6478, 0x9db98a, 0xf0d29a, 0xbf6a5e
];

export const COATS = [
  0x9a7a56, 0x7d8a94, 0xa8836e, 0x77875f,
  0x8a7396, 0xb59a68, 0x96707e, 0x6f8a7d
];
