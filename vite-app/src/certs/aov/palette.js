// ============================================================
//  aov/palette.js: the colours of the AOV certificate, in ONE place.
//  Fire is ember red and orange, Emergency Lighting is emerald and gold. AOV has its own.
//  To change the look of every AOV certificate (page, preview, PDF and email), change ACTIVE below. Nothing else needs to change.
//  The pass, advisory and fail bands keep their own green, amber and red whatever palette is chosen.
// ============================================================
export const PALETTES = {
  A: { name: 'Graphite and Gold', dark: '#17171c', mid: '#34343e', accent: '#b8913a', accentText: '#8f6f22', paper: '#fbfaf7', pale: '#f2e8cf', ink: '#17171c', body: '#3a3a44', muted: '#6c6c78', soft: '#8e8e9a', rule: '#e1ded5', rule2: '#ece9e1', stripe: '#f6f4ee', label: '#f3f1ea', noteBg: '#fbf7ea', noteBd: '#dccfa6' },
  B: { name: 'Teal and Copper', dark: '#0a3340', mid: '#0e6376', accent: '#b9652d', accentText: '#9a4f1f', paper: '#fbfdfd', pale: '#f6e6d8', ink: '#0f242b', body: '#2b4750', muted: '#61767d', soft: '#86989e', rule: '#d5e4e8', rule2: '#e6f0f2', stripe: '#f2f8f9', label: '#eaf3f5', noteBg: '#fbf3ea', noteBd: '#e2c9ae' },
  C: { name: 'Smoke Brown and Champagne', dark: '#2f2118', mid: '#5d4030', accent: '#c29b5c', accentText: '#9a7436', paper: '#fdfaf6', pale: '#f3e6d2', ink: '#2a1d15', body: '#4b3a2f', muted: '#7c6a5c', soft: '#9d8b7d', rule: '#e6dccf', rule2: '#f0e8dd', stripe: '#f8f3ec', label: '#f5eee4', noteBg: '#fbf6ea', noteBd: '#e0cfae' },
  D: { name: 'Slate and Amber', dark: '#1d2733', mid: '#3b5169', accent: '#d98a1f', accentText: '#a8680f', paper: '#fafbfc', pale: '#f7e8cf', ink: '#151d27', body: '#33414f', muted: '#66727f', soft: '#8b96a2', rule: '#dbe1e8', rule2: '#e8ecf1', stripe: '#f3f5f8', label: '#edf0f5', noteBg: '#fcf5e6', noteBd: '#e8d3a8' },
  E: { name: 'Plum and Rose Gold', dark: '#3a1a3f', mid: '#6e2f73', accent: '#c08a7a', accentText: '#9b5d4f', paper: '#fdfafc', pale: '#f5e3de', ink: '#26122a', body: '#4a3350', muted: '#7b6a80', soft: '#9d8da2', rule: '#e8dce9', rule2: '#f1e8f2', stripe: '#f9f4fa', label: '#f4ecf5', noteBg: '#fbf3f0', noteBd: '#e6cbc3' },
  F: { name: 'Midnight Blue and Silver', dark: '#0d2540', mid: '#1d4f7e', accent: '#8d9bb0', accentText: '#5f6f86', paper: '#fafcfe', pale: '#e8edf3', ink: '#0f1c2b', body: '#2d3f52', muted: '#627386', soft: '#8796a8', rule: '#d9e1ea', rule2: '#e7edf3', stripe: '#f3f6fa', label: '#edf2f7', noteBg: '#f4f7fa', noteBd: '#cdd7e2' }
};

export const ACTIVE = 'B';   // chosen by the owner on 23 Dec 2026: Teal and Copper

// The colours every pass, advisory and fail mark uses, whatever the palette
export const STATUS = { redDark: '#7a1010', red: '#9b1c1c', redBg: '#fdf1f1', green: '#166534', amber: '#a16207' };

export const C = Object.assign({}, PALETTES[ACTIVE], STATUS);

// The same colours as an email accent (the email is plain HTML, so it takes the hex values)
export const EMAIL = { dark: C.dark, mid: C.mid, accent: C.accent, accentText: C.accentText, paper: C.paper, pale: C.pale, label: C.label, rule: C.rule };
