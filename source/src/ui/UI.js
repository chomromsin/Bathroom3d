// The interface: colours top left, light along the bottom, camera and settings
// top right, and a small toolbar that follows whatever is being moved.
import { METALS, TILE_SWATCHES } from '../scene/palette.js';
import { OBJECTS } from '../scene/objects.js';
import { fmtHour } from '../scene/time.js';
import { LAMP_KEYS, LIGHTS, LIMITS, SCENES } from '../state.js';
import { VIEWS } from '../controls/Walker.js';
import { T, attr, compass, getLang, relabel, setLang, t } from './i18n.js';
import { colour, h, icon, pills, slider, swatches } from './dom.js';
import { PAINT, THINGS, WOODS, rowOf } from './things.js';

const touch = matchMedia('(pointer: coarse)');
const narrow = matchMedia('(max-width: 760px), (max-height: 520px)');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const btn = (ic, tip, onclick, cls = 'round') => h('button', { type: 'button', class: cls, tip, onclick }, icon(ic));

// Phones from before 2024 have no popovers: stand in with a class and two events
const popovers = 'showPopover' in HTMLElement.prototype;
if (!popovers) {
  const open = new Set(), tell = (p, k, on) => { const e = new Event(k); e.newState = on ? 'open' : 'closed'; p.dispatchEvent(e); };
  const flip = (p, on) => { if (open.has(p) === on) return; if (on) open.forEach((q) => flip(q, false)); tell(p, 'beforetoggle', on); if (on) open.add(p); else open.delete(p); p.classList.toggle('shown', on); tell(p, 'toggle', on); };
  HTMLElement.prototype.showPopover = function () { flip(this, true); }; HTMLElement.prototype.hidePopover = function () { flip(this, false); };
  addEventListener('pointerdown', (e) => { const b = e.target.closest?.('[popovertarget]'); open.forEach((p) => { if (!p.contains(e.target) && b?.getAttribute('popovertarget') !== p.id) flip(p, false); }); }, true);
  addEventListener('click', (e) => { const b = e.target.closest?.('[popovertarget]'), p = b && document.getElementById(b.getAttribute('popovertarget')); if (p) flip(p, !open.has(p)); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') open.forEach((p) => flip(p, false)); });
}

export class UI {
  constructor(root, app) {
    this.root = root; this.app = app; this.syncs = []; this.dirty = true;
    const s = app.state; this.s = s;
    setLang(s.lang);
    root.className = app.simple ? 'ui simple' : 'ui';      // `.full` marks what the light version cannot do
    root.append(this.colours(), this.modeBar(), this.corner(), this.deck(), this.toolbar(), this.floats());
    // after a mouse click the keys belong to walking again, not to the button
    root.addEventListener('pointerup', (e) => { if (e.target.type === 'range') e.target.blur(); });
    root.addEventListener('click', (e) => { if (e.detail) document.activeElement?.blur?.(); });
    if (narrow.matches) this.fold(true);
    this.sync(); this.setMode('walk'); this.sayHint();
  }
  use(c) { this.syncs.push(c.sync); return c.el; }
  sync() { this.dirty = false; this.syncs.forEach((f) => f()); }

  // ── colours ───────────────────────────────────────────────────────────────
  colours() {
    const { app, s } = this;
    const tile = (k) => ({ get: () => s.tile[k], set: (v) => app.setTile({ [k]: v }) });
    const slot = (k) => ({ get: () => s.slots[k][0], set: (v) => app.setSlot(k, v) });
    const line = (label, c) => h('div', { class: 'row' }, h('span', { class: 'lab' }, T(label)), c);
    const walls = h('div', { class: 'body', role: 'tabpanel', id: 'p-walls', 'aria-labelledby': 't-walls' },
      this.use(swatches({ label: 'tiles', colours: TILE_SWATCHES.map(([k, c]) => [c, `c_${k}`]), ...tile('hex') })),
      line('other', this.use(colour({ label: 'other', ...tile('hex') }))),
      h('div', { class: 'full' }, h('h3', {}, T('shape')), this.use(pills({ label: 'shape', options: [0, 1, 2, 3, 4].map((i) => [i, `s${i}`]), ...tile('shape') })),
      h('h3', {}, T('finish')), this.use(pills({ label: 'finish', options: [0, 1, 2].map((i) => [i, `f${i}`]), ...tile('finish') })),
      this.use(slider({ label: 'hand', min: 0, max: 1, step: 0.01, ...tile('hand') })),
      h('div', { class: 'row pair' }, this.use(slider({ label: 'grout', min: LIMITS.grout[0], max: LIMITS.grout[1], step: 0.0005, ...tile('grout') })), this.use(colour({ label: 'grout_c', ...tile('groutHex') })))),
      h('div', { class: 'row lite' }, h('span', { class: 'lab' }, T('grout')), this.use(colour({ label: 'grout_c', ...tile('groutHex') }))),
      h('hr'),
      line('plaster', this.use(colour({ label: 'plaster', ...slot('plaster') }))),
      line('ceiling', this.use(colour({ label: 'ceiling', ...slot('ceiling') }))),
      line('floor', this.use(colour({ label: 'floor', ...slot('floor') }))));

    this.rows = {};
    const things = h('div', { class: 'body list', role: 'tabpanel', id: 'p-things', 'aria-labelledby': 't-things', hidden: true }, THINGS.map((g) => {
      const dots = g.parts.map((p) => { const d = h('i', { class: 'dot' }); this.syncs.push(() => d.style.setProperty('--c', s.slots[p.slot][0])); return d; });
      const body = h('div', { class: 'edit', hidden: true });
      const head = h('button', { type: 'button', class: 'thing', 'aria-expanded': 'false', onclick: () => this.openRow(this.open === g.key ? null : g.key) }, h('span', {}, T(g.key)), h('span', { class: 'dots' }, dots), icon('chev'));
      if (g.special === 'cabinet') {
        const painted = () => s.slots.cabinet[1] > 0.5;
        if (!app.simple) body.append(this.use(pills({ label: 'finish', options: [[false, 'wood'], [true, 'paint']], get: painted, set: (v) => app.setSlot('cabinet', v ? PAINT[1] : WOODS[0], v ? 1 : 0) })));
        const sets = [WOODS, PAINT].map((c, i) => { const w = swatches({ label: 'cabinet', colours: c.map((x) => [x]), ...slot('cabinet') }); this.syncs.push(() => { w.el.hidden = painted() !== !!i; }); return this.use(w); });
        body.append(...sets, line('other', this.use(colour({ label: 'other', ...slot('cabinet') }))));
      } else if (g.special === 'metal') {
        const now = () => Object.keys(METALS).find((k) => METALS[k][0] === s.slots.metal[0]);
        body.append(this.use(pills({ label: 'metal', options: Object.keys(METALS).map((k) => [k, `m_${k}`]), get: now, set: (k) => app.setSlot('metal', ...METALS[k]) })), line('other', this.use(colour({ label: 'other', ...slot('metal') }))));
      } else {
        for (const p of g.parts) {
          if (p.label) body.append(h('h3', {}, T(p.label)));
          body.append(h('div', { class: 'row tight' }, this.use(swatches({ label: p.label ?? g.key, colours: p.colours.map((x) => [x]), ...slot(p.slot) })), this.use(colour({ label: 'other', ...slot(p.slot) }))));
        }
        if (g.special === 'veins' && !app.simple) body.append(this.use(slider({ label: 'veins', min: 0, max: 1, step: 0.01, get: () => s.slots.counter[1], set: (v) => app.setSlot('counter', s.slots.counter[0], v) })));
      }
      const el = h('div', { class: 'item' }, head, body); this.rows[g.key] = { el, head, body };
      return el;
    }));

    this.tabs = [['walls', walls], ['things', things]].map(([k, p]) => ({ k, p, b: h('button', { type: 'button', role: 'tab', id: `t-${k}`, 'aria-controls': `p-${k}`, onclick: () => this.showTab(k) }, T(`tab_${k}`)) }));
    const bar = h('div', { role: 'tablist', class: 'tabs', label: 'panel', onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.showTab(this.tab === 'walls' ? 'things' : 'walls'); this.tabs.find((q) => q.k === this.tab).b.focus(); } } }, this.tabs.map((q) => q.b));
    this.foldBtn = h('button', { type: 'button', class: 'round fold', tip: 'panel', onclick: () => this.fold(!this.folded) }, icon('drop'));
    this.stat = h('div', { class: 'stats', 'aria-hidden': 'true' });
    this.syncs.push(() => { this.stat.hidden = !s.stats; });
    this.panel = h('section', { class: 'panel colours', label: 'panel' }, bar, walls, things);
    this.showTab('walls');
    return h('div', { class: 'left' }, this.stat, this.foldBtn, this.panel);
  }
  fold(v) { this.folded = v; this.panel.hidden = v; this.foldBtn.setAttribute('aria-expanded', String(!v)); this.root.classList.toggle('open', !v); }
  showTab(k) { this.tab = k; this.tabs.forEach((q) => { const on = q.k === k; q.b.setAttribute('aria-selected', String(on)); q.b.tabIndex = on ? 0 : -1; q.p.hidden = !on; }); }
  openRow(k, scroll = false) {
    this.open = k;
    for (const [n, r] of Object.entries(this.rows)) { const on = n === k; r.head.setAttribute('aria-expanded', String(on)); r.body.hidden = !on; }
    if (k && scroll) this.rows[k].el.scrollIntoView({ block: 'nearest' });
  }
  // a surface was clicked in the room: open its colours
  reveal(slot) {
    if (narrow.matches || !slot) return;
    this.fold(false);
    const row = rowOf(slot);
    if (row) { this.showTab('things'); this.openRow(row, true); this.flash(this.rows[row].el); } else { this.showTab('walls'); this.flash(this.panel); }
  }
  flash(el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }

  // ── walk / move ───────────────────────────────────────────────────────────
  modeBar() {
    const { app } = this;
    this.modes = ['walk', 'move'].map((k) => [k, h('button', { type: 'button', class: 'mode', onclick: () => app.setMode(k) }, icon(k === 'walk' ? 'eye' : 'move'), h('span', {}, T(k)))]);
    this.undoB = btn('undo', 'undo', () => app.mover.undo()); this.redoB = btn('redo', 'redo', () => app.mover.redo());
    this.history = h('div', { class: 'group', hidden: true }, this.undoB, this.redoB, btn('home', 'home_all', () => app.mover.homeAll()));
    this.syncs.push(() => { this.undoB.disabled = !app.mover.undoStack.length; this.redoB.disabled = !app.mover.redoStack.length; });
    this.hint = h('p', { class: 'hint' }, T(() => app.simple ? 'hint_simple' : `hint_${app.mode === 'move' ? 'move' : 'walk'}${touch.matches ? '_t' : ''}`));
    return h('div', { class: 'top' }, h('div', { class: 'bar' }, h('div', { class: 'group full', role: 'group', label: 'walk' }, this.modes.map((m) => m[1])), this.history), this.hint);
  }
  setMode(m) {
    this.modes.forEach(([k, b]) => b.setAttribute('aria-pressed', String(k === m)));
    this.history.hidden = m !== 'move'; this.root.dataset.mode = m;
    relabel(); this.sayHint();
  }
  sayHint(ms = 9000) { this.hint.classList.remove('gone'); clearTimeout(this.ht); this.ht = setTimeout(() => this.hint.classList.add('gone'), ms); }

  // ── viewpoints, picture, settings ─────────────────────────────────────────
  pop(id, anchor, ...kids) {
    const p = h('div', popovers ? { class: 'panel pop', id, popover: 'auto' } : { class: 'panel pop plain', id }, kids);
    p.addEventListener('beforetoggle', (e) => { anchor.setAttribute('aria-expanded', String(e.newState === 'open')); });
    p.addEventListener('toggle', (e) => { if (e.newState === 'open') this.place(p, p.anchor ?? anchor); });
    anchor.setAttribute('aria-expanded', 'false'); anchor.setAttribute('popovertarget', id);
    return p;
  }
  place(p, a) {
    const r = a.getBoundingClientRect(), w = p.offsetWidth, q = p.offsetHeight, below = r.bottom + 8 + q < innerHeight;
    p.style.left = `${clamp(r.right - w, 8, Math.max(8, innerWidth - w - 8))}px`;
    p.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - q - 8)}px`;
  }
  corner() {
    const { app, s } = this, val = (k, d, f = (v) => app.set(k, v)) => ({ get: () => s[k], set: f });
    const view = h('button', { type: 'button', class: 'pill big' }, icon('eye'), h('span', {}, T('view')));
    const gear = btn('gear', 'settings', null);
    const vp = this.pop('pop-view', view,
      h('div', { class: 'pills', role: 'group', label: 'view' }, (app.views ?? Object.keys(VIEWS)).map((k) => h('button', { type: 'button', class: 'pill', onclick: () => app.goTo(k) }, T(`v_${k}`)))),
      h('div', { class: 'full' }, this.use(slider({ label: 'height', min: LIMITS.height[0], max: LIMITS.height[1], step: 0.01, fmt: (v) => `${v.toFixed(2)} ${getLang() === 'th' ? 'ม.' : 'm'}`, ...val('height') }))),
      this.use(slider({ label: 'fov', min: LIMITS.fov[0], max: LIMITS.fov[1], step: 1, fmt: (v) => `${Math.round(v)}°`, get: () => app.walker.fov, set: (v) => app.set('fov', v) })));
    const stats = h('input', { type: 'checkbox', onchange: () => app.set('stats', stats.checked) }); this.syncs.push(() => { stats.checked = s.stats; });
    const sure = T(() => (this.sure ? 'reset_sure' : 'reset'));
    const reset = h('button', { type: 'button', class: 'pill wide', onclick: () => {
      if (this.sure) { app.reset(); return; }
      this.sure = true; relabel(); setTimeout(() => { this.sure = false; relabel(); }, 4000);
    } }, sure);
    const sp = this.pop('pop-set', gear,
      h('div', { class: 'full' }, h('h3', {}, T('quality')), this.use(pills({ label: 'quality', options: ['auto', 'low', 'medium', 'high', 'ultra'].map((k) => [k, `q_${k}`]), ...val('quality') })),
      this.use(slider({ label: 'facing', min: LIMITS.facing[0], max: LIMITS.facing[1], step: 1, fmt: (v) => compass(v), ...val('facing', 0, (v) => app.setSky({ facing: v })) }))),
      h('div', { class: 'swap' }, h('p', {}, T(app.simple ? 'is_light' : 'is_full')), h('button', { type: 'button', class: 'pill wide', onclick: () => { app.store(); location.search = app.simple ? '?view=full' : '?view=light'; } }, T(app.simple ? 'to_full' : 'to_light')),
        app.reason ? h('details', {}, h('summary', {}, T('detail')), h('pre', {}, app.reason)) : null),
      this.use(slider({ label: 'ev', min: LIMITS.ev[0], max: LIMITS.ev[1], step: 0.05, fmt: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`, ...val('ev') })),
      h('div', { class: 'row' }, h('span', { class: 'lab' }, T('language')), h('div', { class: 'pills', role: 'group', label: 'language' }, [['th', 'ไทย'], ['en', 'English']].map(([k, n]) => { const b = h('button', { type: 'button', class: 'pill', lang: k, onclick: () => app.setLanguage(k) }, n); this.syncs.push(() => b.setAttribute('aria-pressed', String(s.lang === k))); return b; }))),
      h('label', { class: 'row check' }, stats, h('span', {}, T('stats'))), reset);
    this.pops = [vp, sp];
    return h('div', { class: 'corner' }, view, btn('photo', 'photo', () => app.photo()), btn('hide', 'hide', () => app.setHidden(true)), gear, vp, sp);
  }

  // ── light ─────────────────────────────────────────────────────────────────
  deck() {
    const { app, s } = this;
    const near = (a, b) => Math.abs(((a - b + 36) % 24) - 12) < 0.06;
    const scenes = Object.entries(SCENES).map(([k, v]) => { const b = h('button', { type: 'button', class: 'pill', onclick: () => app.goHour(k) }, T(k)); this.syncs.push(() => b.setAttribute('aria-pressed', String((app.heading ?? null) === k || (!app.heading && near(s.hour, v.hour) && Math.abs(s.clouds - v.clouds) < 0.03)))); return b; });
    // one pop-over serves all five lamps
    let cur = 0; const L = () => s.lamps[cur], set = (p) => app.setLamp(cur, p);
    const name = T(() => LAMP_KEYS[cur]), dots = [];
    let shut = 0; const lp = this.pop('pop-lamp', h('span'),
      h('h3', {}, T('lamp_c'), ' ', name),
      this.use(pills({ label: 'lamp_c', options: Object.entries(LIGHTS).map(([k, v]) => [v, k]), get: () => L().hex, set: (hex) => set({ hex, on: true }) })),
      h('div', { class: 'row' }, h('span', { class: 'lab' }, T('other')), this.use(colour({ label: 'other', get: () => L().hex, set: (hex) => set({ hex, on: true }) }))),
      this.use(slider({ label: 'power', min: LIMITS.power[0], max: LIMITS.power[1], step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`, get: () => L().power, set: (v) => set({ power: v, on: true }) })));
    lp.addEventListener('beforetoggle', (e) => { dots.forEach((d) => d.setAttribute('aria-expanded', String(e.newState === 'open' && d === lp.anchor))); if (e.newState === 'closed') shut = performance.now(); });
    const show = (i) => { const d = dots[i], again = lp.anchor === d && performance.now() - shut < 350; cur = i; lp.anchor = d; relabel(); this.sync(); if (!again) lp.showPopover(); };
    const lamps = LAMP_KEYS.map((k, i) => {
      const b = h('button', { type: 'button', class: 'pill', onclick: () => app.setLamp(i, { on: !s.lamps[i].on }) }, T(k));
      const d = h('button', { type: 'button', class: 'chip lampdot', 'aria-expanded': 'false', onclick: () => show(i) });
      const f = () => d.setAttribute('aria-label', `${t('lamp_c')} ${t(k)}`); this.syncs.push(f); dots.push(d);
      this.syncs.push(() => { b.setAttribute('aria-pressed', String(s.lamps[i].on)); d.style.setProperty('--c', s.lamps[i].hex); });
      return h('div', { class: k === 'bulb' ? 'lamp full' : 'lamp' }, b, d);
    });
    const any = () => s.lamps.some((l) => l.on);
    const all = h('button', { type: 'button', class: 'pill quiet', onclick: () => app.allLamps(!any()) }, T(() => (any() ? 'all_off' : 'all_on')));
    let was = null; this.syncs.push(() => { if (any() !== was) { was = any(); relabel(); } });
    this.playB = h('button', { type: 'button', class: 'round play', onclick: () => app.play(!app.playing) });
    let p0 = null; this.syncs.push(() => { if (p0 !== app.playing) { p0 = app.playing; this.playB.replaceChildren(icon(p0 ? 'pause' : 'play')); } const k = t(p0 ? 'pause' : 'play'); this.playB.title = k; this.playB.setAttribute('aria-label', k); });
    return h('div', { class: 'deck' },
      h('div', { class: 'strip', role: 'group', label: 'scenes' }, scenes),
      h('div', { class: 'strip', role: 'group', label: 'lamps' }, h('span', { class: 'lab' }, T('lamps')), lamps, all),
      h('div', { class: 'time full' }, this.playB,
        this.use(slider({ label: 'time', min: 0, max: 24, step: 1 / 60, fmt: (v) => fmtHour(v), get: () => s.hour, set: (v) => { app.play(false); app.setSky({ hour: v }); }, cls: 'hour' })),
        this.use(slider({ label: 'clouds', min: 0, max: 1, step: 0.01, get: () => s.clouds, set: (v) => app.setSky({ clouds: v }), cls: 'sky' }))),
      lp);
  }

  // while a piece is held the menus step back: it can pass beneath them, and
  // the wheel keeps turning it there
  busy(v) { this.root.classList.toggle('busy', v); }

  // ── what follows the room ─────────────────────────────────────────────────
  toolbar() {
    const { app } = this;
    this.turnB = [btn('left', 'turn_l', () => app.mover.turn(Math.PI / 12)), btn('right', 'turn_r', () => app.mover.turn(-Math.PI / 12))];
    this.toolName = h('span', { class: 'name' });
    this.tools = h('div', { class: 'panel tools', role: 'group', label: 'move', hidden: true }, this.toolName, this.turnB,
      btn('home', 'home', () => { if (!app.mover.home(app.mover.selected)) this.toast('taken'); }), btn('check', 'done', () => app.mover.select(-1)));
    return this.tools;
  }
  floats() {
    this.tip = h('div', { class: 'tip', hidden: true }); this.msg = h('div', { class: 'toast', role: 'status' });
    this.ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); this.ring.setAttribute('class', 'ring'); this.ring.setAttribute('aria-hidden', 'true');
    this.ring.innerHTML = '<path class="a"/><path class="b"/>';
    this.showB = h('button', { type: 'button', class: 'round unhide', tip: 'show', onclick: () => this.app.setHidden(false) }, icon('eye'));
    return [this.ring, this.tip, this.msg, this.showB].reduce((f, e) => (f.append(e), f), document.createDocumentFragment());
  }
  toast(k) { this.msg.textContent = t(k); this.msg.classList.add('on'); clearTimeout(this.mt); this.mt = setTimeout(() => this.msg.classList.remove('on'), 3400); }
  // name of the thing under the pointer
  label(id, x, y) {
    const o = OBJECTS[id]; if (!o) { this.tip.hidden = true; return; }
    let s = t(`o_${o.key}`); const i = this.app.lampAt(id);
    if (i >= 0 && this.app.mode === 'walk') s += ` · ${t(this.s.lamps[i].on ? 'tip_off' : 'tip_on')}`;
    if (this.tip.textContent !== s) this.tip.textContent = s;
    this.tip.hidden = false; const w = this.tip.offsetWidth;
    this.tip.style.transform = `translate(${clamp(x + 16, 6, innerWidth - w - 6)}px, ${clamp(y + 18, 6, innerHeight - 34)}px)`;
  }
  floorRing(p) {
    const a = innerWidth / innerHeight, W = this.app.walker, C = (r) => {
      const q = Array.from({ length: 40 }, (_, k) => W.project([p[0] + Math.cos(k * Math.PI / 20) * r, 0.004, p[2] + Math.sin(k * Math.PI / 20) * r], a));
      return q.some((v) => !v) ? '' : `M${q.map((v) => `${(v[0] * innerWidth).toFixed(1)} ${(v[1] * innerHeight).toFixed(1)}`).join('L')}Z`;
    };
    if (!p) { this.ring.style.opacity = 0; return; }
    this.ring.children[0].setAttribute('d', C(0.15)); this.ring.children[1].setAttribute('d', C(0.035)); this.ring.style.opacity = 1;
  }
  frame(now) {
    if (this.dirty) this.sync();
    const { app } = this, M = app.mover, i = app.mode === 'move' ? M.selected : -1;
    // the toolbar floats above the selected piece
    if (i >= 0 && !M.drag) {
      const w = app.layout.world(i), top = w.pos[1] + OBJECTS[i].box.y[1], a = innerWidth / innerHeight;
      const q = app.walker.project([w.pos[0], Math.min(top + 0.05, 2.45), w.pos[2]], a), k = `o_${OBJECTS[i].key}`;
      if (this.tools.dataset.k !== k + this.s.lang) { this.tools.dataset.k = k + this.s.lang; this.toolName.textContent = t(k); this.turnB.forEach((b) => { b.hidden = !M.turns(i); }); }
      this.tools.hidden = !q;
      if (q) {
        const tw = this.tools.offsetWidth, th = this.tools.offsetHeight;
        this.tools.style.transform = `translate(${clamp(q[0] * innerWidth - tw / 2, 8, innerWidth - tw - 8).toFixed(1)}px, ${clamp(q[1] * innerHeight - th - 14, 64, innerHeight - th - 150).toFixed(1)}px)`;
      }
    } else this.tools.hidden = true;
    // frame rate and resolution, like a renderer's status line
    if (app.drawn) this.n = (this.n || 0) + 1;
    if (!this.t0) this.t0 = now;
    if (now - this.t0 > 500) {
      const f = Math.round(((this.n || 0) * 1000) / (now - this.t0)); this.n = 0; this.t0 = now;
      const p = app.pt, s = `${f ? `${f} fps` : t('still')} · ${p.w}×${p.h} → ${p.W}×${p.H}`; if (this.stat.textContent !== s) this.stat.textContent = s;
    }
  }
}
