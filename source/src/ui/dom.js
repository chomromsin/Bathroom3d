import { T, attr } from './i18n.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'label') attr(el, 'aria-label', v);
    else if (k === 'tip') { attr(el, 'aria-label', v); attr(el, 'title', v); }
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat(3).filter((c) => c != null));
  return el;
}
const P = {
  play: '<path d="M7 5.2v9.6l8-4.8z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 5v10M13 5v10" stroke-width="2.6"/>',
  gear: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.6v2M10 15.4v2M2.6 10h2M15.4 10h2M4.8 4.8l1.4 1.4M13.8 13.8l1.4 1.4M4.8 15.2l1.4-1.4M13.8 6.2l1.4-1.4"/>',
  eye: '<path d="M2.4 10S5.2 5 10 5s7.6 5 7.6 5-2.8 5-7.6 5S2.4 10 2.4 10z"/><circle cx="10" cy="10" r="2.3"/>',
  move: '<path d="M10 2.6v14.8M2.6 10h14.8M7.8 4.6L10 2.4l2.2 2.2M7.8 15.4l2.2 2.2 2.2-2.2M4.6 7.8L2.4 10l2.2 2.2M15.4 7.8l2.2 2.2-2.2 2.2"/>',
  undo: '<path d="M7.2 4.2L3.6 7.8l3.6 3.6"/><path d="M3.8 7.8h7.4a4.4 4.4 0 010 8.8H7.6"/>',
  redo: '<path d="M12.8 4.2l3.6 3.6-3.6 3.6"/><path d="M16.2 7.8H8.8a4.4 4.4 0 000 8.8h3.6"/>',
  left: '<path d="M4.4 4v4h4"/><path d="M4.7 7.8a6.2 6.2 0 11-.5 4.2"/>',
  right: '<path d="M15.6 4v4h-4"/><path d="M15.3 7.8a6.2 6.2 0 10.5 4.2"/>',
  home: '<path d="M3.4 9.4L10 3.8l6.6 5.6"/><path d="M5.2 8.2v8h9.6v-8"/>',
  check: '<path d="M4.2 10.6l3.8 3.8 7.8-8.6"/>',
  photo: '<rect x="2.8" y="5.6" width="14.4" height="10.4" rx="2"/><path d="M7 5.4l1.2-1.9h3.6L13 5.4"/><circle cx="10" cy="10.8" r="2.7"/>',
  drop: '<path d="M10 2.8s5 5.4 5 9a5 5 0 01-10 0c0-3.6 5-9 5-9z"/>',
  chev: '<path d="M6 8l4 4 4-4"/>',
  hide: '<path d="M3 3.5l14 13M8.2 5.2A8.5 8.5 0 0110 5c4.8 0 7.6 5 7.6 5a13 13 0 01-2.3 2.8M12.7 14.5A7.3 7.3 0 0110 15c-4.8 0-7.6-5-7.6-5a13 13 0 013-3.4"/>',
};
export function icon(name) {
  const s = document.createElement('span'); s.className = 'ico'; s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${P[name]}</svg>`;
  return s;
}
// Slider with a filled track and an optional readout
export function slider({ label, min, max, step, get, set, fmt, cls = '' }) {
  const out = fmt ? h('output', { class: 'val' }) : null;
  const inp = h('input', { type: 'range', min, max, step, label, oninput: () => { set(+inp.value); sync(); } });
  const sync = () => {
    const v = get(); if (+inp.value !== v) inp.value = v;
    inp.style.setProperty('--p', `${((v - min) / (max - min)) * 100}%`);
    if (out) { const s = fmt(v); if (out.value !== s) out.value = s; inp.setAttribute('aria-valuetext', s); }
  };
  return { el: h('div', { class: `row slide ${cls}` }, h('span', { class: 'lab' }, T(label)), inp, out), inp, sync };
}
export function colour({ label, get, set }) {
  const inp = h('input', { type: 'color', label, oninput: () => { set(inp.value); sync(); } }), chip = h('label', { class: 'chip well' }, inp);
  const sync = () => { const v = get(); if (inp.value !== v) inp.value = v; chip.style.setProperty('--c', v); };
  return { el: chip, sync };
}
// Row of mutually exclusive pills
export function pills({ label, options, get, set, cls = '' }) {
  const bs = options.map(([v, k]) => h('button', { type: 'button', class: 'pill', onclick: () => { set(v); sync(); } }, T(k)));
  const sync = () => { const v = get(); bs.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === v))); };
  return { el: h('div', { class: `pills ${cls}`, role: 'group', label }, bs), sync };
}
export function swatches({ label, colours, get, set }) {
  const bs = colours.map(([hex, k]) => { const b = h('button', { type: 'button', class: 'chip', onclick: () => { set(hex); sync(); } }); b.style.setProperty('--c', hex); if (k) { attr(b, 'title', k); attr(b, 'aria-label', k); } else { b.title = hex; b.setAttribute('aria-label', hex); } return b; });
  const sync = () => { const v = get().toLowerCase(); bs.forEach((b, i) => b.setAttribute('aria-pressed', String(colours[i][0] === v))); };
  return { el: h('div', { class: 'swatches', role: 'group', label }, bs), sync };
}
