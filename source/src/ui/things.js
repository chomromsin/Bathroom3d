// What can be recoloured, grouped the way people talk about it.
const CERAMIC = ['#f1efea', '#e6dcc8', '#a9b7a0', '#7f98a6', '#c98f80', '#2b2c30'];
const PAINT = ['#f1ece1', '#a9b39c', '#2f4a3c', '#26364f', '#c79a86', '#2a2a2c'];
const TEXTILE = ['#efece4', '#d9c7ab', '#9fb8a4', '#5f7d94', '#c98a72', '#3b3b40'];
const GLAZE = ['#8fc0bd', '#e2cdb4', '#d99a55', '#b5452a', '#3e5c8a', '#f2f0ea', '#2b2c30'];
export const WOODS = ['#b28e63', '#cdb48c', '#8a6040', '#5c3d29', '#a5673f', '#3a322c'];
const part = (slot, colours, label = null) => ({ slot, colours, label });

export const THINGS = [
  { key: 'cabinet', parts: [part('cabinet', WOODS)], special: 'cabinet' },
  { key: 'counter', parts: [part('counter', ['#ebe8e2', '#cfc4b2', '#9d9a95', '#2a2b2d', '#5f7a6c', '#d3b0a4'])], special: 'veins' },
  { key: 'basin', parts: [part('basin', CERAMIC)] },
  { key: 'tub', parts: [part('tubOut', [...CERAMIC.slice(0, 5), '#1f3a34', '#2b2c30'], 'tubOut'), part('tubIn', CERAMIC, 'tubIn')] },
  { key: 'metal', parts: [part('metal', [])], special: 'metal' },
  { key: 'towelsets', parts: [part('towelA', TEXTILE, 'towelA'), part('towelB', TEXTILE, 'towelB')] },
  { key: 'stool', parts: [part('stool', ['#6d4128', ...WOODS.slice(0, 3), '#2b2622'])] },
  { key: 'toilet', parts: [part('toilet', CERAMIC)] },
  { key: 'plants', parts: [part('pot', ['#bd7550', '#d8cfc0', '#8c8f8a', '#40594a', '#2f3136'], 'pot'), part('leaf', ['#557f38', '#3f6a41', '#7f9a58', '#8a7a34', '#7d4a4e'], 'leaf')] },
  { key: 'windows', parts: [part('frame', PAINT, 'frame'), part('sill', ['#efece6', '#cfc4b2', '#8f8c87', '#2f3032'], 'sill')] },
  { key: 'door', parts: [part('door', PAINT)] },
  { key: 'mat', parts: [part('mat', TEXTILE)] },
  { key: 'vase', parts: [part('vase', GLAZE)] },
  { key: 'mug', parts: [part('mug', GLAZE)] },
  { key: 'bowl', parts: [part('bowl', GLAZE)] },
  { key: 'tray', parts: [part('tray', ['#a98458', ...WOODS.slice(1, 4)])] },
  { key: 'bottle', parts: [part('bottle', ['#5f3517', '#2f4a30', '#24405c', '#8a8d86', '#26262a'])] },
  { key: 'small', parts: [part('candle', ['#f0e6d2', '#c98f80', '#8fa08a', '#55585f'], 'candle'), part('soap', ['#dfe9e2', '#efe2c6', '#e3b9ae', '#9db3a0'], 'soap'), part('cup', CERAMIC, 'cup')] },
];
export const rowOf = (slot) => THINGS.find((t) => t.parts.some((p) => p.slot === slot))?.key ?? null;
export { PAINT };
