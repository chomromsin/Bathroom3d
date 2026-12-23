// Everything the visitor can change, with defaults, limits and persistence.
import { SLOTS } from './scene/palette.js';

const KEY = 'bathroom-sdf/1';
export const SCENES = {
  morning: { hour: 8.5, clouds: 0.32 }, noon: { hour: 12.3, clouds: 0.38 }, cloudy: { hour: 13.0, clouds: 0.92 },
  sunset: { hour: 17.3, clouds: 0.35 }, dusk: { hour: 18.8, clouds: 0.30 }, night: { hour: 23.5, clouds: 0.20 },
};
export const FINISHES = [0.07, 0.24, 0.52];                    // roughness: gloss, satin, matt
export const LAMP_KEYS = ['sconceL', 'sconceR', 'pendant', 'candle', 'bulb'];
export const LAMP_INDEX = [0, 1, 2, 4, 3];                      // UI order → shader order
export const LIGHTS = { warm: '#ffd2a1', neutral: '#ffe9d0', cool: '#f4f6ff' };
export const LIMITS = {
  hand: [0, 1], grout: [0.0015, 0.008], hour: [0, 24], clouds: [0, 1], facing: [90, 270], height: [1.0, 1.95], fov: [24, 82], ev: [-2, 2], power: [0.1, 2.5],
};

export const defaults = () => ({
  lang: 'th',
  tile: { hex: '#1f6b45', shape: 0, finish: 0, hand: 0.55, grout: 0.003, groutHex: '#b9b2a4' },
  slots: Object.fromEntries(SLOTS.filter((s) => s.key !== 'tile' && s.key !== 'grout').map((s) => [s.key, [s.hex, s.w]])),
  lamps: LAMP_KEYS.map(() => ({ on: false, hex: LIGHTS.warm, power: 1 })),
  hour: SCENES.noon.hour, clouds: SCENES.noon.clouds, facing: 207,
  quality: 'auto', height: 1.6, fov: 66, ev: 0, stats: true,
});

const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const lim = (k, v, d) => (Number.isFinite(v) ? Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v)) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);

// Saved data may be old or damaged: take only what makes sense
export function sanitize(raw) {
  const s = defaults(); if (!raw || typeof raw !== 'object') return s;
  s.lang = pick(raw.lang, ['th', 'en'], s.lang);
  const t = raw.tile ?? {};
  if (isHex(t.hex)) s.tile.hex = t.hex; if (isHex(t.groutHex)) s.tile.groutHex = t.groutHex;
  s.tile.shape = pick(t.shape, [0, 1, 2, 3, 4], 0); s.tile.finish = pick(t.finish, [0, 1, 2], 0);
  s.tile.hand = lim('hand', t.hand, s.tile.hand); s.tile.grout = lim('grout', t.grout, s.tile.grout);
  for (const k in s.slots) { const v = raw.slots?.[k]; if (Array.isArray(v) && isHex(v[0]) && Number.isFinite(v[1])) s.slots[k] = [v[0], Math.min(1, Math.max(0, v[1]))]; }
  s.lamps.forEach((l, i) => { const v = raw.lamps?.[i]; if (!v) return; l.on = v.on === true; if (isHex(v.hex)) l.hex = v.hex; l.power = lim('power', v.power, 1); });
  for (const k of ['hour', 'clouds', 'facing', 'height', 'fov', 'ev']) s[k] = lim(k, raw[k], s[k]);
  s.quality = pick(raw.quality, ['auto', 'low', 'medium', 'high', 'ultra'], 'auto'); s.stats = raw.stats !== false;
  return s;
}
export function load() {
  try { const r = JSON.parse(localStorage.getItem(KEY)); return { state: sanitize(r?.state), items: r?.items ?? null }; } catch { return { state: defaults(), items: null }; }
}
export function save(state, items) { try { localStorage.setItem(KEY, JSON.stringify({ state, items })); } catch { /* private window */ } }
export function forget() { try { localStorage.removeItem(KEY); } catch { /* private window */ } }
