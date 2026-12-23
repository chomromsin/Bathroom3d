// Every movable thing in the room. Indices match the O_* constants in the shaders.
//   on      where it lives: floor · wall · ceiling · top (rests on something) · fixed
//   box     half extents x, z and height range y in the object's own space
//   parent  what it stands on by default; children travel with their parent
const D2R = Math.PI / 180;

export const ROOM = { w: 3.10, h: 2.50, d: 3.30, wx0: 0.60, wx1: 2.60, wy0: 0.80, wy1: 2.25, sill: 0.803 };

// Wall frames: which plane, which way it faces
export const WALLS = {
  mirror: { rot: 90 * D2R, axis: 'x', at: 0, n: [1, 0, 0] },
  window: { rot: 0, axis: 'z', at: 0, n: [0, 0, 1] },
  toilet: { rot: -90 * D2R, axis: 'x', at: ROOM.w, n: [-1, 0, 0] },
  door: { rot: 180 * D2R, axis: 'z', at: ROOM.d, n: [0, 0, -1] },
};

const O = (key, on, pos, rot, box, more = {}) => ({ key, on, pos, rot, box, ...more });

export const OBJECTS = [
  O('window', 'fixed', [0, 0, 0], 0, null),
  O('door', 'fixed', [1.55, 0, 3.30], 180, null),
  O('trim', 'fixed', [0, 0, 0], 0, null),
  O('vanity', 'wall', [0, 0, 1.72], 90, { x: 0.636, z: [0, 0.494], y: [0.395, 0.86] }, { wall: 'mirror', yMin: -0.30, yMax: 0.25, top: 0.86, solid: true }),
  O('basin', 'top', [0.02, 0.86, 0.25], 0, { x: 0.255, z: 0.186, y: [0, 0.136] }, { parent: 3, round: true, rests: ['vanity'] }),
  O('mirror', 'wall', [0, 1.72, 1.72], 90, { x: 0.37, z: [0, 0.03], y: [-0.52, 0.52] }, { wall: 'mirror' }),
  O('sconceL', 'wall', [0, 1.76, 2.27], 90, { x: 0.056, z: [0, 0.145], y: [-0.05, 0.155] }, { wall: 'mirror', lamp: 0 }),
  O('sconceR', 'wall', [0, 1.76, 1.17], 90, { x: 0.056, z: [0, 0.145], y: [-0.05, 0.155] }, { wall: 'mirror', lamp: 1 }),
  O('pendant', 'ceiling', [1.55, 2.50, 1.70], 0, { x: 0.10, z: 0.10, y: [-0.45, 0] }, { lamp: 2, round: true }),
  O('tapsBasin', 'wall', [0, 1.10, 1.72], 90, { x: 0.135, z: [0, 0.18], y: [-0.06, 0.06] }, { wall: 'mirror' }),
  O('tub', 'floor', [1.62, 0, 0.62], 0, { x: 0.838, z: 0.394, y: [0, 0.61] }, { solid: true, round: true }),
  O('tapsTub', 'wall', [1.62, 0.70, 0], 0, { x: 0.135, z: [0, 0.19], y: [-0.06, 0.06] }, { wall: 'window' }),
  O('tray', 'top', [0.42, 0.571, 0], 0, { x: 0.078, z: 0.425, y: [0, 0.021] }, { parent: 10, top: 0.021, rests: ['tub'] }),
  O('candle', 'top', [0, 0.021, -0.20], 0, { x: 0.037, z: 0.037, y: [0, 0.10] }, { parent: 12, lamp: 4, round: true }),
  O('soap', 'top', [0, 0.021, 0.03], 0, { x: 0.056, z: 0.056, y: [0, 0.032] }, { parent: 12, round: true }),
  O('plant', 'floor', [0.40, 0, 0.50], 0, { x: 0.135, z: 0.135, y: [0, 0.86] }, { solid: true, anywhere: true, round: true }),
  O('rail', 'wall', [3.10, 1.17, 0.58], -90, { x: 0.265, z: [0, 0.105], y: [-0.565, 0.565] }, { wall: 'toilet' }),
  O('stool', 'floor', [2.78, 0, 1.22], 0, { x: 0.172, z: 0.172, y: [0, 0.457] }, { solid: true, top: 0.4555, round: true }),
  O('towels', 'top', [0, 0.4555, 0], 0, { x: 0.160, z: 0.130, y: [0, 0.172] }, { parent: 17 }),
  O('paper', 'wall', [3.10, 0.78, 1.62], -90, { x: 0.12, z: [0, 0.112], y: [-0.09, 0.045] }, { wall: 'toilet' }),
  O('flush', 'wall', [3.10, 1.00, 2.18], -90, { x: 0.125, z: [0, 0.02], y: [-0.083, 0.083] }, { wall: 'toilet' }),
  O('toilet', 'wall', [3.10, 0, 2.18], -90, { x: 0.182, z: [0, 0.54], y: [0.09, 0.44] }, { wall: 'toilet', yMin: 0, yMax: 0, solid: true }),
  O('mat', 'floor', [1.50, 0, 1.42], 4, { x: 0.40, z: 0.265, y: [0, 0.012] }, { flat: true }),
  O('bottle', 'top', [-0.40, 0.86, 0.17], 0, { x: 0.036, z: 0.036, y: [0, 0.20] }, { parent: 3, round: true }),
  O('cup', 'top', [0.34, 0.86, 0.15], 0, { x: 0.037, z: 0.037, y: [0, 0.195] }, { parent: 3, round: true }),
  O('mug', 'top', [1.03, 0.803, -0.05], 0, { x: 0.050, z: 0.042, y: [0, 0.086] }),
  O('bowl', 'top', [1.31, 0.803, -0.05], 0, { x: 0.061, z: 0.061, y: [0, 0.046], round: true }),
  O('vase', 'top', [2.28, 0.803, -0.05], 0, { x: 0.068, z: 0.068, y: [0, 0.182], round: true }),
  O('bulb', 'air', [2.20, 1.35, 2.00], 0, { x: 0.045, z: 0.045, y: [-0.045, 0.045] }, { lamp: 3, hidden: true, round: true }),
];

// Horizontal places a small object can be put down on (support's own space)
export const SUPPORTS = [
  { on: 'vanity', y: 0.86, x: [-0.63, 0.63], z: [0.005, 0.489] },
  { on: 'stool', y: 0.4555, r: 0.168 },
  { on: 'tray', y: 0.021, x: [-0.078, 0.078], z: [-0.425, 0.425] },
  { on: 'toilet', y: 0.4462, x: [-0.165, 0.165], z: [0.07, 0.52] },
  { on: 'towels', y: 0.172, x: [-0.125, 0.125], z: [-0.095, 0.095] },
  { on: 'tub', y: 0.5665, x: [-0.50, 0.50], z: [0, 0], rail: true },     // the board slides along the rim
  { on: 'mat', y: 0.011, x: [-0.39, 0.39], z: [-0.255, 0.255] },
  { on: null, y: 0.803, x: [0.605, 2.595], z: [-0.128, 0.064] },          // window sill
  { on: null, y: 0, x: [0, ROOM.w], z: [0, ROOM.d] },                    // floor
];
// Holes in the walls that nothing may cover: [wall, u0, u1, y0, y1], u along x
export const OPENINGS = [['window', 0.505, 2.695, 0.765, 2.30], ['door', 1.025, 2.075, 0, 2.135]];
// the bath rim rises a little towards both ends
export const tubLift = (x) => { const q = (x / 0.835) ** 2; return 0.036 * q * q + 0.010 * q; };
export const INDEX = Object.fromEntries(OBJECTS.map((o, i) => [o.key, i]));

// Palette slot behind every (object, part), mirrors SLOT in materials.wgsl
export const PART_SLOT = {
  window: ['frame', 'sill', 'metal'], door: ['door', 'door', 'metal'], trim: ['metal'], vanity: ['cabinet', 'counter', 'metal'], basin: ['basin', 'metal'],
  mirror: ['metal', 'metal'], sconceL: ['metal'], sconceR: ['metal'], pendant: ['metal'], tapsBasin: ['metal'], tub: ['tubOut', 'tubIn', 'metal'], tapsTub: ['metal'],
  tray: ['tray'], candle: ['candle'], soap: ['cup', 'soap'], plant: ['pot', 'pot', 'leaf'], rail: ['metal', 'towelA', 'towelB'], stool: ['stool'],
  towels: ['towelA', 'towelB'], paper: ['metal'], flush: ['toilet', 'metal'], toilet: ['toilet', 'toilet'], mat: ['mat'], bottle: ['bottle'],
  cup: ['cup'], mug: ['mug'], bowl: ['bowl'], vase: ['vase', 'vase'],
};
export function slotAt(id, part, y) {
  if (id >= 32) {
    if (id === 36) return 'floor';
    if (id === 37 || id === 38) return 'ceiling';
    return id <= 33 || y < 1.2 ? 'tile' : 'plaster';
  }
  const p = PART_SLOT[OBJECTS[id]?.key];
  return p ? p[part] ?? p[0] : null;
}

export const LAMP_CENTRE = [[0, 0.098, 0.088], [0, 0.098, 0.088], [0, -0.345, 0], [0, 0, 0], [0.0015, 0.092, 0]];
export const LAMP_RADIUS = [0.055, 0.055, 0.10, 0.045, 0.010];
export const LAMP_OBJ = [6, 7, 8, 28, 13];

export const deg = (d) => d * D2R;
export const rotY = (r, [x, y, z]) => { const c = Math.cos(r), s = Math.sin(r); return [c * x + s * z, y, -s * x + c * z]; };
export const unrotY = (r, [x, y, z]) => { const c = Math.cos(r), s = Math.sin(r); return [c * x - s * z, y, s * x + c * z]; };

// Live state of the furniture: local transforms, resolved to world space on demand
export class Layout {
  constructor() { this.items = OBJECTS.map(() => ({})); this.reset(); }
  reset() {
    OBJECTS.forEach((o, i) => Object.assign(this.items[i], {
      parent: o.parent ?? -1, pos: [...o.pos], rot: deg(o.rot), hidden: !!o.hidden,
    }));
    this.version = (this.version || 0) + 1;
  }
  world(i) {
    const it = this.items[i];
    if (it.parent < 0) return { pos: it.pos, rot: it.rot };
    const p = this.world(it.parent), q = rotY(p.rot, it.pos);
    return { pos: [p.pos[0] + q[0], p.pos[1] + q[1], p.pos[2] + q[2]], rot: p.rot + it.rot };
  }
  // place i at a world transform, optionally on a new parent
  setWorld(i, pos, rot, parent = this.items[i].parent) {
    const it = this.items[i];
    it.parent = parent;
    if (parent < 0) { it.pos = [...pos]; it.rot = rot; } else {
      const p = this.world(parent);
      it.pos = unrotY(p.rot, [pos[0] - p.pos[0], pos[1] - p.pos[1], pos[2] - p.pos[2]]);
      it.rot = rot - p.rot;
    }
    this.version++;
  }
  childrenOf(i) { return this.items.flatMap((it, k) => (it.parent === i ? [k, ...this.childrenOf(k)] : [])); }
  family(i) { return [i, ...this.childrenOf(i)]; }
  toJSON() { return this.items.map((it) => [it.parent, ...it.pos.map((v) => +v.toFixed(4)), +it.rot.toFixed(4)]); }
  fromJSON(a) {
    if (!Array.isArray(a) || a.length !== this.items.length || a.some((r) => !Array.isArray(r) || r.length !== 5 || r.some((v) => !Number.isFinite(v)))) return false;
    a.forEach((r, i) => { if (OBJECTS[i].on !== 'fixed') Object.assign(this.items[i], { parent: r[0], pos: r.slice(1, 4), rot: r[4] }); });
    this.version++;
    return true;
  }
}
