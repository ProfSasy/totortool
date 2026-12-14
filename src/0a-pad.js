/* ============================ CONTROLLER VIRTUALE ============================
   Disegni stilizzati (originali, senza loghi) dei controller supportati, animati con i dati reali:
   tasti, stick, grilletti analogici, touchpad, barra luminosa, LED giocatore, vibrazione e inclinazione (giroscopio).
   Senza controller è un'anteprima interattiva: si possono premere i tasti e trascinare gli stick. */

const PAD_NAMES = {
  sony: { south: 'Croce ✕', east: 'Cerchio ○', west: 'Quadrato □', north: 'Triangolo △', l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3 (pressione stick sinistro)', r3: 'R3 (pressione stick destro)', sel: 'Share', start: 'Options', home: 'Tasto PS', tpad: 'Click del touchpad', mute: 'Mute microfono', fnl: 'Fn sinistro', fnr: 'Fn destro', bl: 'Paletta posteriore sinistra', br: 'Paletta posteriore destra' },
  xbox: { south: 'A', east: 'B', west: 'X', north: 'Y', l1: 'LB', r1: 'RB', l2: 'LT', r2: 'RT', l3: 'Pressione stick sinistro', r3: 'Pressione stick destro', sel: 'Visualizza', start: 'Menu', home: 'Tasto Guida', share: 'Condividi', p1: 'Paletta P1', p2: 'Paletta P2', p3: 'Paletta P3', p4: 'Paletta P4' },
  nintendo: { south: 'B', east: 'A', west: 'Y', north: 'X', l1: 'L', r1: 'R', l2: 'ZL', r2: 'ZR', l3: 'Pressione stick sinistro', r3: 'Pressione stick destro', sel: 'Meno −', start: 'Più +', home: 'Home', capture: 'Cattura', sl: 'SL', sr: 'SR' },
  generic: { south: 'Tasto in basso', east: 'Tasto a destra', west: 'Tasto a sinistra', north: 'Tasto in alto', l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3', sel: 'Select', start: 'Start', home: 'Home' },
};
const PAD_COMMON = { up: 'Freccia su', down: 'Freccia giù', left: 'Freccia sinistra', right: 'Freccia destra', L: 'Analogico sinistro', R: 'Analogico destro', tpad: 'Touchpad', light: 'Barra luminosa' };

/* ---------- primitive SVG ---------- */
const PS = {
  rr: (x, y, w, h, r, rot, cx, cy) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"${rot ? ` transform="rotate(${rot} ${cx != null ? cx : x + w / 2} ${cy != null ? cy : y + h / 2})"` : ''}/>`,
  grip: (cx, cy, w, h, rot) => PS.rr(cx - w / 2, cy - h / 2, w, h, w / 2, rot, cx, cy),
  c: (x, y, r, a = '') => `<circle cx="${x}" cy="${y}" r="${r}" ${a}/>`,
};
// una "parte" interattiva
const pk = (k, inner, cls = '') => `<g class="pk ${cls}" data-k="${k}">${inner}</g>`;
const pbtn = (k, x, y, r, lab = '', cls = '') => pk(k, PS.c(x, y, r, 'class="bf"') + (lab ? `<text x="${x}" y="${y}" class="bl">${lab}</text>` : ''), cls);
const prect = (k, x, y, w, h, r, lab = '', cls = '') => pk(k, `<rect class="bf" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>` + (lab ? `<text x="${x + w / 2}" y="${y + h / 2}" class="bl sm">${lab}</text>` : ''), cls);
function pstick(k, x, y, R, edge) {
  const cap = R * 0.72;
  return pk(k, `${PS.c(x, y, R, `class="sb${edge ? ' edge' : ''}"`)}${PS.c(x, y, R * 0.42, 'class="sg"')}<g class="cap" data-x="${x}" data-y="${y}" data-t="${(R * 0.42).toFixed(1)}">${PS.c(x, y, cap, 'class="bf"')}${PS.c(x, y, cap * 0.62, 'class="cr"')}</g>${PS.c(x, y, 3, 'class="sd"')}`, 'stick');
}
function ptrig(k, x, y, w, h, lab, digital) {
  return pk(k, `<clipPath id="cl-${k}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(16, h / 2)}"/></clipPath><rect class="bf" x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(16, h / 2)}"/><rect class="tf" clip-path="url(#cl-${k})" x="${x}" y="${y}" width="${w}" height="0" data-y="${y}" data-h="${h}"/><text x="${x + w / 2}" y="${y + h / 2 - 3}" class="bl sm">${lab}</text>`, 'trig' + (digital ? ' dig' : ''));
}
const pbump = (k, x, y, w, h, lab) => prect(k, x, y, w, h, h / 2, lab, 'bump');
function pdpadSplit(x, y, s = 1) { // frecce separate (PlayStation)
  const a = (k, rot) => pk(k, `<path class="bf" transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" d="M-11 -14 L-11 -40 Q-11 -44 -7 -44 L7 -44 Q11 -44 11 -40 L11 -14 L0 -5 Z"/><path class="ar" transform="translate(${x} ${y}) rotate(${rot}) scale(${s})" d="M-5 -26 L0 -33 L5 -26 Z"/>`);
  return a('up', 0) + a('right', 90) + a('down', 180) + a('left', 270);
}
function pdpadCross(x, y, s = 1) { // croce direzionale unica (Xbox, Nintendo, generico)
  const L = 34 * s, W = 13 * s;
  const arm = (k, rot) => pk(k, `<path class="bf" transform="translate(${x} ${y}) rotate(${rot})" d="M${-W} ${-W} L${-W} ${-L + 4} Q${-W} ${-L} ${-W + 4} ${-L} L${W - 4} ${-L} Q${W} ${-L} ${W} ${-L + 4} L${W} ${-W} Z"/><path class="ar" transform="translate(${x} ${y}) rotate(${rot})" d="M-4.5 ${-L + 15} L0 ${-L + 9} L4.5 ${-L + 15} Z"/>`);
  return `<rect class="dc" x="${x - W}" y="${y - W}" width="${2 * W}" height="${2 * W}"/>` + arm('up', 0) + arm('right', 90) + arm('down', 180) + arm('left', 270);
}
function pdpadDots(x, y, d, r) { // frecce a pulsanti tondi (Joy-Con sinistro)
  const b = (k, dx, dy, rot) => pk(k, PS.c(x + dx, y + dy, r, 'class="bf"') + `<path class="ar" transform="translate(${x + dx} ${y + dy}) rotate(${rot})" d="M-4.5 2.5 L0 -4 L4.5 2.5 Z"/>`);
  return b('up', 0, -d, 0) + b('right', d, 0, 90) + b('down', 0, d, 180) + b('left', -d, 0, 270);
}
function pface(x, y, d, r, style, sw) { // 4 tasti d'azione; sw = layout Nintendo (A a destra)
  const pos = { north: [0, -d], east: [d, 0], south: [0, d], west: [-d, 0] };
  const sym = {
    sony: { north: `<path class="sy t" d="M0 -7 L7 5 L-7 5 Z"/>`, east: `<circle class="sy c" r="6.5"/>`, south: `<path class="sy x" d="M-6 -6 L6 6 M6 -6 L-6 6"/>`, west: `<rect class="sy q" x="-6" y="-6" width="12" height="12"/>` },
  }[style];
  const let_ = style === 'xbox' ? { north: 'Y', east: 'B', south: 'A', west: 'X' } : sw ? { north: 'X', east: 'A', south: 'B', west: 'Y' } : { north: 'Y', east: 'B', south: 'A', west: 'X' };
  let s = '';
  for (const k of ['north', 'east', 'south', 'west']) {
    const [dx, dy] = pos[k], cx = x + dx, cy = y + dy;
    s += pk(k, PS.c(cx, cy, r, 'class="bf"') + (sym ? `<g transform="translate(${cx} ${cy})">${sym[k]}</g>` : `<text x="${cx}" y="${cy}" class="bl ${style === 'xbox' ? 'xb-' + let_[k] : ''}">${let_[k]}</text>`));
  }
  return s;
}
const ppaddle = (k, cx, cy, w, h, rot, lab) => pk(k, `<rect class="bf" x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="${h / 2}" transform="rotate(${rot} ${cx} ${cy})"/><text x="${cx}" y="${cy}" class="bl xs">${lab}</text>`, 'paddle');


/* sagoma simmetrica continua: metà destra in curve di Bézier, poi specchiata */
function padOutline(o) {
  const C = 300, { top, sx, sy, gx, gy, gw, iy } = o, go = gx + gw / 2, gi = gx - gw / 2, gm = gy - gw * 0.42, ix = Math.min(o.ix, gi - 48);
  const segs = [ // [c1, c2, fine]
    [[C + (sx - C) * 0.55, top], [sx, top + (sy - top) * 0.15], [sx, sy]],
    [[sx + 3, sy + (gm - sy) * 0.45], [go + 4, gm - (gm - sy) * 0.3], [go, gm]],
    [[go - 1, gy + gw * 0.2], [gi + 1, gy + gw * 0.2], [gi, gm]],
    [[gi - 2, gm - (gm - iy) * 0.8], [ix + 30, iy], [ix, iy]],
    [[ix - 34, iy + 2], [C + 50, iy + 6], [C, iy + 6]],
  ];
  const f = v => v.toFixed(1), P = p => f(p[0]) + ' ' + f(p[1]), M = p => [600 - p[0], p[1]];
  let d = `M${C} ${top}`, st = [[C, top]];
  for (const [a, b, e] of segs) { d += ` C${P(a)} ${P(b)} ${P(e)}`; st.push(e); }
  for (let i = segs.length - 1; i >= 0; i--) { const [a, b] = segs[i]; d += ` C${P(M(b))} ${P(M(a))} ${P(M(st[i]))}`; }
  return d + ' Z';
}

/* ---------- modelli ---------- */
const PAD_MODELS = {
  ds4: {
    name: 'DualShock 4', fam: 'sony', extra: 'tpad', lr: 'light',
    back: () => ptrig('l2', 150, 16, 82, 44, 'L2') + ptrig('r2', 368, 16, 82, 44, 'R2') + pbump('l1', 140, 50, 98, 20, 'L1') + pbump('r1', 362, 50, 98, 20, 'R1'),
    shell: () => padOutline({ top: 70, sx: 480, sy: 118, gx: 446, gy: 372, gw: 94, ix: 392, iy: 284 }),
    front: () => pk('light', `<rect class="lb" x="246" y="64" width="108" height="9" rx="4.5"/>`) +
      pk('tpad', `<rect class="tp" x="230" y="82" width="140" height="88" rx="10"/><g class="fingers"></g>`) +
      `<g class="grill">${[0, 1, 2, 3, 4, 5].map(i => PS.c(285 + i * 6, 188, 1.6)).join('')}</g>` +
      prect('sel', 194, 98, 22, 11, 5.5) + prect('start', 384, 98, 22, 11, 5.5) +
      pdpadSplit(172, 150) + pface(428, 150, 34, 16, 'sony') +
      pstick('L', 234, 236, 38) + pstick('R', 366, 236, 38) + pbtn('home', 300, 222, 12, '', 'ps'),
  },
  ds5: {
    name: 'DualSense', fam: 'sony', extra: 'tpad', two: true, sel: 'Create',
    back: () => ptrig('l2', 140, 16, 88, 46, 'L2') + ptrig('r2', 372, 16, 88, 46, 'R2') + pbump('l1', 130, 52, 100, 20, 'L1') + pbump('r1', 370, 52, 100, 20, 'R1'),
    shell: () => padOutline({ top: 72, sx: 492, sy: 124, gx: 456, gy: 380, gw: 106, ix: 400, iy: 302 }),
    front: (edge) => `<rect class="panel" x="194" y="176" width="212" height="104" rx="48"/>` +
      pk('light', `<rect class="lb" x="216" y="92" width="5" height="74" rx="2.5"/><rect class="lb" x="379" y="92" width="5" height="74" rx="2.5"/>`) +
      pk('tpad', `<rect class="tp${edge ? ' dk' : ''}" x="226" y="80" width="148" height="96" rx="16"/><g class="fingers"></g>`) +
      `<g class="pled">${[0, 1, 2, 3, 4].map(i => PS.c(284 + i * 8, 186, 2.4, `data-i="${i}"`)).join('')}</g>` +
      prect('sel', 199, 88, 10, 24, 5) + prect('start', 391, 88, 10, 24, 5) +
      pdpadSplit(162, 152) + pface(440, 152, 34, 15, 'sony') +
      pstick('L', 238, 232, 37, edge) + pstick('R', 362, 232, 37, edge) + pbtn('home', 300, 236, 12, '', 'ps') + prect('mute', 287, 258, 26, 9, 4.5, '', 'mute') +
      (edge ? prect('fnl', 219, 285, 28, 11, 5.5, 'Fn') + prect('fnr', 353, 285, 28, 11, 5.5, 'Fn') +
        ppaddle('bl', 168, 335, 48, 20, 14, 'retro') + ppaddle('br', 432, 335, 48, 20, -14, 'retro') : ''),
  },
  xbox: {
    name: 'Xbox (One / Series)', fam: 'xbox', extra: 'share',
    back: () => ptrig('l2', 150, 18, 84, 44, 'LT') + ptrig('r2', 366, 18, 84, 44, 'RT') + pbump('l1', 140, 56, 104, 20, 'LB') + pbump('r1', 356, 56, 104, 20, 'RB'),
    shell: () => padOutline({ top: 78, sx: 480, sy: 132, gx: 440, gy: 370, gw: 108, ix: 392, iy: 280 }),
    front: (elite) => pbtn('home', 300, 108, 17, '', 'guide') + pbtn('sel', 258, 152, 9, '', 'small') + pbtn('start', 342, 152, 9, '', 'small') + prect('share', 291, 168, 18, 9, 4.5) +
      pstick('L', 192, 150, 36) + pdpadCross(246, 226) + pstick('R', 356, 226, 36) + pface(410, 150, 36, 16, 'xbox') +
      (elite ? `<g class="pled">${[0, 1, 2].map(i => PS.c(290 + i * 10, 134, 2.4)).join('')}</g>` +
        ppaddle('p3', 168, 318, 40, 16, 21, 'P3') + ppaddle('p4', 186, 352, 40, 16, 21, 'P4') + ppaddle('p1', 432, 318, 40, 16, -21, 'P1') + ppaddle('p2', 414, 352, 40, 16, -21, 'P2') : ''),
  },
  pro: {
    name: 'Switch Pro Controller', fam: 'nintendo', extra: 'capture',
    back: () => ptrig('l2', 150, 22, 84, 42, 'ZL', true) + ptrig('r2', 366, 22, 84, 42, 'ZR', true) + pbump('l1', 142, 60, 100, 20, 'L') + pbump('r1', 358, 60, 100, 20, 'R'),
    shell: () => padOutline({ top: 82, sx: 478, sy: 134, gx: 438, gy: 364, gw: 102, ix: 388, iy: 276 }),
    front: () => pbtn('sel', 258, 110, 9, '−', 'small') + pbtn('start', 342, 110, 9, '+', 'small') + prect('capture', 265, 143, 15, 15, 3) + pbtn('home', 328, 150, 10, '', 'small') +
      `<g class="pled">${[0, 1, 2, 3].map(i => PS.c(285 + i * 10, 268, 2.2)).join('')}</g>` +
      pstick('L', 196, 148, 36) + pdpadCross(252, 222) + pstick('R', 350, 222, 36) + pface(408, 148, 34, 15, 'nintendo', true),
  },
  jl: {
    name: 'Joy-Con (L)', fam: 'nintendo', single: 'L',
    back: () => ptrig('l2', 272, 2, 66, 30, 'ZL', true) + pbump('l1', 262, 24, 84, 18, 'L'),
    shell: () => 'M358 40 H306 A58 58 0 0 0 248 98 V318 A58 58 0 0 0 306 376 H358 Z',
    front: () => `<rect class="rail" x="358" y="48" width="12" height="320" rx="4"/>` + prect('sl', 360, 104, 8, 40, 3, '', 'rl') + prect('sr', 360, 272, 8, 40, 3, '', 'rl') +
      pbtn('sel', 336, 64, 8, '−', 'small') + pstick('L', 303, 120, 32) + pdpadDots(303, 226, 28, 13) + prect('capture', 311, 314, 14, 14, 3) +
      `<g class="pled">${[0, 1, 2, 3].map(i => PS.c(364, 168 + i * 12, 2)).join('')}</g>`,
  },
  jr: {
    name: 'Joy-Con (R)', fam: 'nintendo', single: 'R',
    back: () => ptrig('r2', 262, 2, 66, 30, 'ZR', true) + pbump('r1', 254, 24, 84, 18, 'R'),
    shell: () => 'M242 40 H294 A58 58 0 0 1 352 98 V318 A58 58 0 0 1 294 376 H242 Z',
    front: () => `<rect class="rail" x="230" y="48" width="12" height="320" rx="4"/>` + prect('sr', 232, 104, 8, 40, 3, '', 'rl') + prect('sl', 232, 272, 8, 40, 3, '', 'rl') +
      pbtn('start', 264, 64, 8, '+', 'small') + pface(297, 120, 28, 13, 'nintendo', true) + pstick('R', 297, 226, 32) + pbtn('home', 282, 320, 10, '', 'small') +
      `<g class="pled">${[0, 1, 2, 3].map(i => PS.c(236, 168 + i * 12, 2)).join('')}</g>`,
  },
  gen: {
    name: 'Controller generico', fam: 'generic', extra: null,
    back: () => ptrig('l2', 150, 46, 84, 40, 'L2') + ptrig('r2', 366, 46, 84, 40, 'R2') + pbump('l1', 140, 80, 100, 18, 'L1') + pbump('r1', 360, 80, 100, 18, 'R1'),
    shell: () => padOutline({ top: 98, sx: 488, sy: 142, gx: 432, gy: 334, gw: 98, ix: 386, iy: 272 }),
    front: () => pdpadCross(182, 162, 0.9) + pface(418, 162, 32, 14, 'generic') + prect('sel', 258, 146, 20, 9, 4.5, '', 'small') + prect('start', 322, 146, 20, 9, 4.5, '', 'small') +
      pbtn('home', 300, 182, 10, '', 'small') + pstick('L', 248, 228, 32) + pstick('R', 352, 228, 32),
  },
};
PAD_MODELS.edge = Object.assign({}, PAD_MODELS.ds5, { name: 'DualSense Edge', edge: true });
PAD_MODELS.elite = Object.assign({}, PAD_MODELS.xbox, { name: 'Xbox Elite', elite: true });
const PAD_ORDER = ['ds4', 'ds5', 'edge', 'xbox', 'elite', 'pro', 'jl', 'jr', 'gen'];

function padSvg(key) {
  const m = PAD_MODELS[key], extra = m.edge || m.elite, d = m.shell();
  return `<svg viewBox="0 0 600 400" class="padsvg m-${key}" role="img" aria-label="${m.name} virtuale">
    <defs>
      <linearGradient id="gShell" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--sh)"/><stop offset="1" style="stop-color:var(--sh3)"/></linearGradient>
      <linearGradient id="gBtn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--raised)"/><stop offset="1" style="stop-color:var(--surf)"/></linearGradient>
      <radialGradient id="gCap" cx=".42" cy=".36" r=".7"><stop offset="0" style="stop-color:var(--hover)"/><stop offset="1" style="stop-color:var(--surf)"/></radialGradient>
      <radialGradient id="gBase" r=".55"><stop offset=".55" style="stop-color:var(--screen)"/><stop offset="1" style="stop-color:var(--screen-edge)"/></radialGradient>
      <clipPath id="cpShell"><path d="${d}"/></clipPath>
    </defs>
    <g class="back">${m.back()}</g>
    <g class="shell"><path class="sf" d="${d}"/><path class="si" d="${d}" clip-path="url(#cpShell)"/><path class="so" d="${d}"/></g>
    <g class="mot"><ellipse class="mL" cx="${m.single ? 303 : 160}" cy="${m.single ? 300 : 300}" rx="34" ry="46"/>${m.single ? '' : '<ellipse class="mR" cx="440" cy="300" rx="34" ry="46"/>'}</g>
    <g class="front">${m.front(extra)}</g></svg>`;
}

/* ---------- da driver/frame a stato canonico ---------- */
const PAD_SONY = { cross: 'south', circle: 'east', square: 'west', triangle: 'north', share: 'sel', options: 'start', ps: 'home' };
const PAD_NIN = { a: 'east', b: 'south', x: 'north', y: 'west', l: 'l1', r: 'r1', zl: 'l2', zr: 'r2', ls: 'l3', rs: 'r3', minus: 'sel', plus: 'start' };
const PAD_STD = ['south', 'east', 'west', 'north', 'l1', 'r1', 'l2', 'r2', 'sel', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right', 'home', 'extra'];

function padModelFor(drv) {
  if (!drv) return null;
  const M = { DS4: 'ds4', DS5: 'ds5', DS5E: 'edge', 'NS-PRO': 'pro', 'NS-JL': 'jl', 'NS-JR': 'jr' };
  if (M[drv.model]) return M[drv.model];
  const id = (drv.gid || drv.name || '').toLowerCase();
  if (/elite/.test(id)) return 'elite';
  if (drv.family === 'xbox') return 'xbox';
  if (drv.family === 'sony') return /0df2|edge/.test(id) ? 'edge' : /0ce6|dualsense/.test(id) ? 'ds5' : 'ds4';
  if (drv.family === 'nintendo') return /2006|joy-con \(l\)/.test(id) ? 'jl' : /2007|joy-con \(r\)/.test(id) ? 'jr' : 'pro';
  return 'gen';
}

const Pad = {
  key: null, auto: true, pv: { btn: {}, L: { x: 0, y: 0 }, R: { x: 0, y: 0 }, l2: 0, r2: 0 }, drag: null,
  tilt: { on: true, lp: null, zero: null, yaw: 0, n: 0, t: 0 }, rum: null, last: {}, presses: [],

  init() {
    const sel = $('#padModel'); if (!sel) return;
    sel.innerHTML = '<option value="">Automatico</option>' + PAD_ORDER.map(k => `<option value="${k}">${PAD_MODELS[k].name}</option>`).join('');
    sel.value = ''; // senza controller: anteprima del modello scelto l'ultima volta
    sel.onchange = () => { if (!App.drv && sel.value) store.set('pad.preview', sel.value); this.pick(); };
    $('#padTilt').checked = store.get('pad.tilt', true); this.tilt.on = $('#padTilt').checked;
    $('#padTilt').onchange = e => { this.tilt.on = e.target.checked; store.set('pad.tilt', e.target.checked); };
    $('#padZero').onclick = () => { this.tilt.zero = null; this.tilt.n = 0; this.tilt.yaw = 0; toast('Inclinazione azzerata: tieni il controller fermo nella posizione “dritta”.', 'info'); };
    const box = $('#padView');
    box.addEventListener('pointermove', e => this.hover(e));
    box.addEventListener('pointerleave', () => { $('#padTip').hidden = true; this.hk = null; });
    box.addEventListener('pointerdown', e => this.down(e));
    window.addEventListener('pointerup', () => this.up());
    window.addEventListener('pointercancel', () => this.up());
    this.pick();
    const loop = () => { requestAnimationFrame(loop); try { this.frame(); } catch (e) { console.warn('pad', e); } };
    requestAnimationFrame(loop);
  },
  // scelta del modello da mostrare
  pick() {
    const forced = App.drv ? $('#padModel').value : '', det = padModelFor(App.drv);
    if (!App.drv && $('#padModel').value) store.set('pad.preview', $('#padModel').value);
    const k = forced || det || store.get('pad.preview', 'ds4');
    this.auto = !forced;
    const o = $('#padModel').options[0]; o.textContent = det ? 'Automatico: ' + PAD_MODELS[det].name : 'Anteprima: ' + PAD_MODELS[k].name;
    if (k !== this.key) { this.key = k; $('#padView').innerHTML = padSvg(k); this.els = null; this.tilt.zero = null; this.tilt.n = 0; }
    this.mode();
  },
  mode() {
    const live = !!App.drv;
    $('#padCard').classList.toggle('preview', !live);
    $('#padHint').innerHTML = live ? 'Si muove con il controller: premi i tasti, muovi gli stick, inclina il controller. Passa sopra una parte per leggerne il valore.'
      : 'Anteprima: <b>clicca i tasti</b> e <b>trascina gli stick</b> per provarla. Collegando un controller, il disegno giusto compare da solo.';
  },
  bind(drv) {
    if (!drv || drv._padWrapped) return;
    const orig = drv.rumble.bind(drv);
    drv.rumble = async (l, r, ms) => { this.rum = { l: +l || 0, r: +r || 0, t: now(), ms: ms || 0 }; return orig(l, r, ms); };
    drv._padWrapped = true;
  },
  onAttach(drv) { this.bind(drv); this.rum = null; this.presses = []; $('#padModel').value = ''; this.pick(); },
  onDetach() { this.rum = null; $('#padModel').value = ''; this.pick(); },

  // stato canonico corrente (dal controller o dall'anteprima)
  state() {
    const d = App.drv, f = App.cur;
    if (!d || !f) { const sg = (PAD_MODELS[this.key] || {}).single; return { btn: this.pv.btn, L: sg === 'R' ? null : this.pv.L, R: sg === 'L' ? null : this.pv.R, l2: this.pv.l2, r2: this.pv.r2, touch: null, imu: null, live: false }; }
    const m = PAD_MODELS[this.key] || {}, b = {};
    if (d.model === 'GP') {
      PAD_STD.forEach((k, i) => { if (f.btn['b' + i]) b[k === 'extra' ? (m.extra || 'extra') : k] = true; });
    } else {
      const map = d.family === 'nintendo' ? PAD_NIN : d.family === 'sony' ? PAD_SONY : {};
      for (const [id, v] of Object.entries(f.btn)) if (v) b[map[id] || id] = true;
    }
    let L = f.L, R = f.R;
    if (m.single === 'R') { R = f.L; L = null; }
    const tg = f.trig;
    const l2 = tg ? tg.L : b.l2 ? 1 : 0, r2 = tg ? tg.R : b.r2 ? 1 : 0;
    return { btn: b, L, R, l2, r2, touch: f.touch, imu: f.imu, bat: f.bat, live: true };
  },

  q(sel) { return $('#padView').querySelector(sel); },
  cache() {
    const v = $('#padView'); const els = { pk: {}, cap: {}, tf: {} };
    v.querySelectorAll('.pk').forEach(g => { els.pk[g.dataset.k] = g; });
    v.querySelectorAll('.cap').forEach(g => { els.cap[g.closest('.pk').dataset.k] = g; });
    v.querySelectorAll('.tf').forEach(r => { els.tf[r.closest('.pk').dataset.k] = r; });
    els.fingers = v.querySelector('.fingers'); els.leds = [...v.querySelectorAll('.pled circle')];
    els.mL = v.querySelector('.mL'); els.mR = v.querySelector('.mR'); els.svg = v.querySelector('svg');
    this.els = els;
  },

  frame() {
    if (App.panel !== 'home' || !$('#padView') || document.hidden) return;
    if (!this.els) this.cache();
    const E = this.els, s = this.state(), m = PAD_MODELS[this.key];
    // tasti
    for (const [k, g] of Object.entries(E.pk)) {
      if (k === 'L' || k === 'R' || k === 'light') continue;
      let on = !!s.btn[k];
      if (k === 'l2' || k === 'r2') on = (s[k] || 0) > 0.04 || !!s.btn[k];
      if (g._on !== on) { g._on = on; g.classList.toggle('on', on); if (on && s.live) this.press(k); }
    }
    // stick
    for (const k of ['L', 'R']) {
      const cap = E.cap[k]; if (!cap) continue; const p = s[k] || { x: 0, y: 0 }, t = +cap.dataset.t;
      cap.setAttribute('transform', `translate(${(p.x * t).toFixed(2)} ${(p.y * t).toFixed(2)})`);
      const g = E.pk[k], on = !!s.btn[k === 'L' ? 'l3' : 'r3'] || (m.single && !!s.btn[k === 'L' ? 'l3' : 'r3']);
      if (g._on !== on) { g._on = on; g.classList.toggle('on', on); }
      g.classList.toggle('moved', Math.hypot(p.x, p.y) > 0.08);
    }
    // grilletti
    for (const k of ['l2', 'r2']) {
      const r = E.tf[k]; if (!r) continue; const v = clamp(s[k] || 0, 0, 1), H = +r.dataset.h;
      r.setAttribute('height', (H * v).toFixed(1));
    }
    // touchpad
    if (E.fingers) {
      const tp = E.fingers.previousElementSibling, sz = (App.drv && App.drv.touchSize) || [1920, 942];
      const pts = (s.touch || []).filter(t => t.active);
      const x0 = +tp.getAttribute('x'), y0 = +tp.getAttribute('y'), w = +tp.getAttribute('width'), hh = +tp.getAttribute('height');
      const html = pts.map(t => `<circle class="fg" cx="${(x0 + t.x / sz[0] * w).toFixed(1)}" cy="${(y0 + t.y / sz[1] * hh).toFixed(1)}" r="7"/>`).join('');
      if (html !== E._fh) { E._fh = html; E.fingers.innerHTML = html; }
    }
    // luce, LED giocatore, mute
    const out = App.drv && App.drv.out;
    const lb = E.pk.light;
    if (lb) { const col = out && (out.r || out.g || out.b) ? `rgb(${out.r},${out.g},${out.b})` : s.live ? 'rgb(0,0,64)' : 'var(--y)'; if (lb._c !== col) { lb._c = col; lb.style.setProperty('--lc', col); } }
    if (E.leds.length) { const mask = out ? out.player || 0 : s.live ? 0 : 4; E.leds.forEach((c, i) => c.classList.toggle('lit', !!(mask & (1 << i)))); }
    if (E.pk.mute) E.pk.mute.classList.toggle('led', !!(out && out.mute));
    // vibrazione
    let rl = 0, rr = 0;
    if (out && 'rl' in out) { rl = out.rl / 255; rr = out.rr / 255; }
    else if (this.rum && (!this.rum.ms || now() - this.rum.t < this.rum.ms)) { rl = this.rum.l / 255; rr = this.rum.r / 255; }
    if (E.mL) E.mL.style.opacity = (rl * 0.9).toFixed(2); if (E.mR) E.mR.style.opacity = (rr * 0.9).toFixed(2);
    const amp = Math.max(rl, rr);
    E.svg.classList.toggle('shake', amp > 0.02); E.svg.style.setProperty('--amp', (0.6 + amp * 2.2).toFixed(2) + 'px');
    // inclinazione
    this.tiltFrame(s);
    // leggende sotto al disegno
    const t = now(); if (!this._lt || t - this._lt > 120) { this._lt = t; this.readout(s); if (this.hk) this.tipText(); }
  },

  tiltFrame(s) {
    const T = this.tilt, wrap = $('#padTiltWrap');
    if (!s.imu || !T.on) { if (wrap._tr !== '') { wrap._tr = ''; wrap.style.transform = ''; } T.ang = null; return; }
    const a = s.imu.a, g = s.imu.g, fam = PAD_MODELS[this.key].fam;
    T.lp = T.lp ? T.lp.map((v, i) => v + (a[i] - v) * 0.18) : a.slice();
    // asse verticale = quello con più gravità quando si azzera; destra/sinistra fisso per famiglia
    if (!T.up || !T.zero) { const m = T.lp.map(Math.abs); T.up = m.indexOf(Math.max(...m)); }
    const lr = fam === 'nintendo' ? (T.up === 1 ? 0 : 1) : (T.up === 0 ? 1 : 0), up = T.up, fb = 3 - lr - up;
    const roll = Math.atan2(T.lp[lr], Math.abs(T.lp[up]) + 1e-6) * 57.3, pitch = Math.atan2(T.lp[fb], Math.abs(T.lp[up]) + 1e-6) * 57.3;
    const t = now(), dt = T.t ? Math.min(0.05, (t - T.t) / 1000) : 0; T.t = t;
    T.yaw = (T.yaw + (g[up] || 0) * dt) * Math.pow(0.9, dt * 10);
    T.n++;
    if (!T.zero && T.n > 25) T.zero = [roll, pitch];
    if (!T.zero) return;
    const R = clamp(roll - T.zero[0], -40, 40), P = clamp(pitch - T.zero[1], -40, 40), Y = clamp(T.yaw, -30, 30);
    T.ang = [P, R];
    const tr = `rotateX(${(-P).toFixed(1)}deg) rotateY(${R.toFixed(1)}deg) rotateZ(${(-Y).toFixed(1)}deg)`;
    if (wrap._tr !== tr) { wrap._tr = tr; wrap.style.transform = tr; }
  },

  name(k) {
    const m = PAD_MODELS[this.key], fam = m.fam, N = PAD_NAMES[fam] || {};
    if (k === 'sel' && m.sel) return m.sel;
    if (k === 'tpad') return 'Touchpad';
    return N[k] || PAD_COMMON[k] || k;
  },
  label(k) { // nome breve per l'elenco dei tasti premuti
    const n = this.name(k); return n.replace(/^(Freccia|Tasto|Pressione|Click del) /, '').replace(/ \(.+\)$/, '');
  },
  press(k) { this.presses.unshift(this.label(k)); this.presses.length = Math.min(this.presses.length, 8); },

  readout(s) {
    const m = PAD_MODELS[this.key], f2 = v => (v >= 0 ? ' ' : '−') + Math.abs(v).toFixed(2);
    const held = Object.keys(s.btn).filter(k => s.btn[k]).map(k => this.label(k));
    const parts = [];
    parts.push(`<span class="tag"><b>${esc(m.name)}</b>${s.live && !this.auto ? ' · scelto a mano' : ''}</span>`);
    if (s.L) parts.push(`<span class="tag mono">${this.name('L').replace('Analogico ', 'Stick ')} ${f2(s.L.x)} ${f2(s.L.y)}</span>`);
    if (s.R) parts.push(`<span class="tag mono">${this.name('R').replace('Analogico ', 'Stick ')} ${f2(s.R.x)} ${f2(s.R.y)}</span>`);
    if (!m.single || m.single === 'L') parts.push(`<span class="tag mono">${this.name('l2')} ${pct(s.l2 || 0, 0)}</span>`);
    if (!m.single || m.single === 'R') parts.push(`<span class="tag mono">${this.name('r2')} ${pct(s.r2 || 0, 0)}</span>`);
    if (this.tilt.ang) parts.push(`<span class="tag mono">inclinazione ↕ ${this.tilt.ang[0].toFixed(0)}° ↔ ${this.tilt.ang[1].toFixed(0)}°</span>`);
    const html = parts.join('') + `<div class="padheld">${held.length ? 'Premuti ora: <b>' + held.map(esc).join(' + ') + '</b>' : s.live && this.presses.length ? 'Ultimi tasti: ' + this.presses.map(esc).join(' · ') : '&nbsp;'}</div>`;
    const el = $('#padRead'); if (el._h !== html) { el._h = html; el.innerHTML = html; }
  },

  /* ---------- interazione ---------- */
  hover(e) {
    if (this.drag) this.dragMove(e);
    const g = this.drag ? this.drag.g : e.target.closest('.pk'), tip = $('#padTip');
    if (!g) { tip.hidden = true; this.hk = null; return; }
    this.hk = g.dataset.k; this.tipText();
    const box = $('#padCard').getBoundingClientRect();
    tip.hidden = false; tip.style.left = (e.clientX - box.left + 14) + 'px'; tip.style.top = (e.clientY - box.top + 14) + 'px';
  },
  tipText() {
    const k = this.hk, s = this.state(), tip = $('#padTip'); let v = '';
    if (k === 'L' || k === 'R') { const p = s[k] || { x: 0, y: 0 }; v = `X ${p.x.toFixed(3)} · Y ${p.y.toFixed(3)} · raggio ${pct(Math.hypot(p.x, p.y), 0)}`; }
    else if (k === 'l2' || k === 'r2') v = (PAD_MODELS[this.key].fam === 'nintendo' ? (s[k] ? 'premuto (digitale)' : 'rilasciato (digitale)') : pct(s[k] || 0, 0) + ' di corsa');
    else if (k === 'tpad') { const n = (s.touch || []).filter(t => t.active).length; v = n ? n + (n > 1 ? ' dita' : ' dito') : 'nessun dito'; if (s.btn.tpad) v += ' · click premuto'; }
    else if (k === 'light') { const o = App.drv && App.drv.out; v = o ? `colore impostato R${o.r} G${o.g} B${o.b}` : 'colore impostato dal controller'; }
    else if (/^p[1-4]$/.test(k)) v = 'sul retro · il browser non le legge: si rimappano solo dall’app Accessori Xbox';
    else if (k === 'bl' || k === 'br') v = (s.btn[k] ? 'premuta' : 'rilasciata') + ' · sul retro';
    else v = s.btn[k] ? 'premuto' : 'rilasciato';
    tip.innerHTML = `<b>${esc(this.name(k))}</b><span>${esc(v)}</span>`;
  },
  down(e) {
    const g = e.target.closest('.pk'); if (!g) return;
    const k = g.dataset.k;
    if (e.pointerType !== 'mouse') this.hover(e);
    if (App.drv) return; // con il controller collegato il disegno segue il controller
    e.preventDefault();
    if (k === 'L' || k === 'R') { this.drag = { k, g }; $('#padView').setPointerCapture && $('#padView').setPointerCapture(e.pointerId); this.dragMove(e); return; }
    if (k === 'l2' || k === 'r2') { this.pv[k] = 1; this.pv.btn[k] = true; this.held = k; return; }
    if (k === 'light') return;
    this.pv.btn[k] = true; this.held = k;
  },
  dragMove(e) {
    const d = this.drag, cap = d.g.querySelector('.cap'), svg = this.els.svg;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const t = +cap.dataset.t * 1.0;
    let x = (p.x - +cap.dataset.x) / t, y = (p.y - +cap.dataset.y) / t; const r = Math.hypot(x, y); if (r > 1) { x /= r; y /= r; }
    this.pv[d.k] = { x, y };
  },
  up() {
    if (this.drag) { const k = this.drag.k; this.drag = null; this.spring(k); }
    if (this.held) { const k = this.held; this.held = null; this.pv.btn[k] = false; if (k === 'l2' || k === 'r2') this.pv[k] = 0; }
  },
  spring(k) { // ritorno al centro con un piccolo rimbalzo, come una molla vera
    const p0 = Object.assign({}, this.pv[k]), t0 = now();
    const step = () => { if (this.drag) return; const t = (now() - t0) / 1000, a = Math.exp(-t / 0.045) * Math.cos(2 * Math.PI * t / 0.11); this.pv[k] = { x: p0.x * a, y: p0.y * a }; if (t < 0.35) requestAnimationFrame(step); else this.pv[k] = { x: 0, y: 0 }; };
    step();
  },
};
