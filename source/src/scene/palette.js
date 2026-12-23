// Material slots, in the order of the M_* constants in common.wgsl.
// Colours are sRGB hex; w is a per-slot parameter (roughness, veining, painted…).
const S = (key, hex, w = 0) => ({ key, hex, w });
export const SLOTS = [
  S('tile', '#1f6b45'), S('grout', '#b9b2a4'), S('plaster', '#e9e3d6'), S('ceiling', '#f1ede4'),
  S('floor', '#b4aa9b'), S('cabinet', '#b28e63', 0), S('counter', '#ebe8e2', 0.35), S('basin', '#f1efea'),
  S('tubOut', '#f1efea'), S('tubIn', '#f3f1ec'), S('metal', '#e9c27a', 0.13), S('towelA', '#efece4'),
  S('towelB', '#9fb8a4'), S('stool', '#6d4128'), S('toilet', '#f2f0eb'), S('frame', '#f1eee7'),
  S('sill', '#efece6', 0.25), S('door', '#efebe2'), S('pot', '#bd7550'), S('leaf', '#557f38'),
  S('mug', '#8fc0bd'), S('bowl', '#e2cdb4'), S('vase', '#d99a55'), S('mat', '#e4dccb'),
  S('candle', '#f0e6d2'), S('bottle', '#5f3517'), S('cup', '#ece9e2'), S('tray', '#a98458'), S('soap', '#dfe9e2'),
];
export const SLOT = Object.fromEntries(SLOTS.map((s, i) => [s.key, i]));

export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function hexToLinear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => srgbToLinear(v / 255));
}

export const TILE_SWATCHES = [
  ['green', '#1f6b45'], ['sage', '#8a9f86'], ['emerald', '#127a55'], ['olive', '#6b6b2f'], ['teal', '#1f4f5c'], ['blue', '#1f3a8a'],
  ['terracotta', '#b5452a'], ['mustard', '#c1933a'], ['pink', '#d6938f'], ['cream', '#e5dccb'], ['white', '#f2f0ed'], ['black', '#1c1d22'],
];
export const METALS = {
  brass: ['#e9c27a', 0.13], chrome: ['#e2e4e6', 0.07], copper: ['#e59a78', 0.13], black: ['#2b2a29', 0.36], nickel: ['#cbc3b6', 0.24],
};
