// Controller simulati per i test di TotorTool (DualShock 4, DualSense, DualSense Edge, Switch Pro, Xbox).
// Si inietta nella pagina prima del caricamento: window.__MOCK sceglie il controller, window.__sim permette di muovere stick, tasti e grilletti.
(() => {
  const MODE = window.__MOCK || 'ds4';
  const sim = window.__sim = {
    L: { x: 0, y: 0 }, R: { x: 0, y: 0 }, l2: 0, r2: 0, btn: {}, noise: 0.004,
    offL: { x: 0.06, y: -0.02 }, offR: { x: 0.0, y: 0.01 }, // drift fisico simulato (DS4)
    nv: 1, calCenter: { L: { x: 0, y: 0 }, R: { x: 0, y: 0 } }, samples: [], log: [],
    script: null,
    ft: [12000, 12500, 12100, 12400, 53500, 53000, 53400, 53100, 33500, 32000, 32768, 33000], // DS5: LL LT RL RT LR LB RR RB LX LY RX RY
    trueCenter: { L: [32768, 32768], R: [32768, 32768] },
  };
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.8;
  const clampb = v => Math.max(0, Math.min(255, Math.round(v)));
  function phys(s) { // posizione fisica + offset + rumore
    const p = sim[s], o = s === 'L' ? sim.offL : sim.offR;
    return { x: p.x + o.x + gauss() * sim.noise, y: p.y + o.y + gauss() * sim.noise };
  }
  sim.scale = { L: { xp: 1.08, xn: 1.08, yp: 1.08, yn: 1.08 }, R: { xp: 1.08, xn: 1.08, yp: 1.08, yn: 1.08 } };
  function ds4byte(s) {
    const p = phys(s), c = sim.calCenter[s], k = sim.scale[s], vx = p.x - c.x, vy = p.y - c.y;
    if (sim.rangeMax) { const m = sim.rangeMax[s]; m.xp = Math.max(m.xp, vx); m.xn = Math.max(m.xn, -vx); m.yp = Math.max(m.yp, vy); m.yn = Math.max(m.yn, -vy); }
    return [clampb(127.5 + vx * (vx >= 0 ? k.xp : k.xn) * 127.5), clampb(127.5 + vy * (vy >= 0 ? k.yp : k.yn) * 127.5)];
  }
  function ds5byte(s) {
    const p = sim[s], i = s === 'L' ? 0 : 1, f = sim.ft;
    const [LLo, LTo, LRo, LBo, Xo, Yo] = s === 'L' ? [0, 1, 4, 5, 8, 9] : [2, 3, 6, 7, 10, 11];
    const rx = 32768 + (p.x + (s === 'L' ? 0.03 : 0)) * 21000 + gauss() * 40, ry = 32768 + (p.y + (s === 'L' ? -0.02 : 0)) * 21000 + gauss() * 40;
    const ox = rx >= f[Xo] ? (rx - f[Xo]) / (f[LRo] - f[Xo]) : (rx - f[Xo]) / (f[Xo] - f[LLo]);
    const oy = ry >= f[Yo] ? (ry - f[Yo]) / (f[LBo] - f[Yo]) : (ry - f[Yo]) / (f[Yo] - f[LTo]);
    return [clampb(127.5 + ox * 127.5), clampb(127.5 + oy * 127.5)];
  }
  const dvOf = (id, bytes, n) => { const a = new Uint8Array(n); a[0] = id; a.set(bytes.slice(0, n - 1), 1); return new DataView(a.buffer); };

  class FakeDev {
    constructor(v, p, feats, outs) { this.vendorId = v; this.productId = p; this.opened = false; this.productName = 'Fake'; this.collections = [{ featureReports: feats.map(([id, n]) => ({ reportId: id, items: [{ reportCount: n, reportSize: 8 }] })), outputReports: outs.map(id => ({ reportId: id })) }]; this.oninputreport = null; this._last = {}; }
    async open() { this.opened = true; this._t = setInterval(() => this._tick(), 4); }
    async close() { this.opened = false; clearInterval(this._t); }
    _emit(id, arr) { if (this.oninputreport) this.oninputreport({ reportId: id, data: new DataView(new Uint8Array(arr).buffer), device: this }); }
  }
  class FakeDS4 extends FakeDev {
    constructor() { super(0x054c, 0x09cc, [[0x02, 36], [0x05, 40], [0x08, 47], [0x11, 2], [0x12, 15], [0x81, 6], [0x90, 63], [0x91, 3], [0x92, 3], [0xa0, 6], [0xa3, 48]], [0x05]); this.cmd = null; }
    _tick() {
      if (sim.script) sim.script(performance.now());
      const d = new Array(63).fill(0); const [lx, ly] = ds4byte('L'), [rx, ry] = ds4byte('R');
      d[0] = lx; d[1] = ly; d[2] = rx; d[3] = ry; const b = sim.btn;
      d[4] = 8 | (b.square ? 0x10 : 0) | (b.cross ? 0x20 : 0) | (b.circle ? 0x40 : 0) | (b.triangle ? 0x80 : 0);
      if (b.up) d[4] = (d[4] & 0xF0) | 0; if (b.right) d[4] = (d[4] & 0xF0) | 2; if (b.down) d[4] = (d[4] & 0xF0) | 4; if (b.left) d[4] = (d[4] & 0xF0) | 6;
      d[5] = (b.l1 ? 1 : 0) | (sim.l2 > 100 ? 4 : 0) | (b.r1 ? 2 : 0) | (sim.r2 > 100 ? 8 : 0) | (b.share ? 0x10 : 0) | (b.options ? 0x20 : 0) | (b.l3 ? 0x40 : 0) | (b.r3 ? 0x80 : 0);
      d[6] = (b.ps ? 1 : 0) | (b.tpad ? 2 : 0); d[7] = sim.l2; d[8] = sim.r2;
      const g = [Math.round(gauss() * 8), Math.round(gauss() * 8), Math.round(gauss() * 8)], a = sim.acc ? sim.acc.map(v => Math.round(v * 8192)) : [Math.round(gauss() * 30), Math.round(gauss() * 30), 8192 + Math.round(gauss() * 30)];
      const w16 = (i, v) => { v &= 0xFFFF; d[i] = v & 0xff; d[i + 1] = v >> 8; };
      [12, 14, 16].forEach((o, k) => w16(o, g[k])); [18, 20, 22].forEach((o, k) => w16(o, a[k]));
      d[29] = 0x1B; d[34] = sim.touch ? 0x01 : 0x80; if (sim.touch) { const x = sim.touch[0], y = sim.touch[1]; d[35] = x & 0xff; d[36] = ((x >> 8) & 0xf) | ((y & 0xf) << 4); d[37] = y >> 4; } d[38] = 0x80;
      this._emit(0x01, d);
    }
    async sendReport(id, data) { sim.log.push(['out', id, [...data].slice(0, 10)]); }
    async sendFeatureReport(id, data) {
      const a = [...new Uint8Array(data.buffer || data)]; sim.log.push(['set', id, a.slice(0, 8)]);
      if (id === 0xa0 && a[0] === 10 && a[1] === 2) sim.nv = 0;
      if (id === 0xa0 && a[0] === 10 && a[1] === 1) sim.nv = 1;
      if (id === 0x90) {
        this.cmd = a.slice(0, 4);
        if (a[0] === 1 && a[2] === 1) sim.samples = [];
        if (a[0] === 1 && a[2] === 2) sim.rangeMax = { L: { xp: 0, xn: 0, yp: 0, yn: 0 }, R: { xp: 0, xn: 0, yp: 0, yn: 0 } };
        if (a[0] === 2 && a[2] === 2 && sim.rangeMax) { for (const st of ['L', 'R']) for (const k of ['xp', 'xn', 'yp', 'yn']) if (sim.rangeMax[st][k] > 0.3) sim.scale[st][k] = 1 / sim.rangeMax[st][k]; sim.log.push(['range', JSON.stringify(sim.scale)]); sim.rangeMax = null; }
        if (a[0] === 3 && a[1] === 1) sim.samples.push({ L: phys('L'), R: phys('R') });
        if (a[0] === 2 && a[2] === 1 && sim.samples.length) { for (const s of ['L', 'R']) { sim.calCenter[s] = { x: sim.samples.reduce((q, z) => q + z[s].x, 0) / sim.samples.length, y: sim.samples.reduce((q, z) => q + z[s].y, 0) / sim.samples.length }; } sim.log.push(['center', sim.samples.length, JSON.stringify(sim.calCenter)]); }
      }
    }
    async receiveFeatureReport(id) {
      if (id === 0xa3) { const enc = new TextEncoder(); const b = new Array(48).fill(0); enc.encode('Sep 21 2018').forEach((c, i) => b[i] = c); enc.encode('04:50:51').forEach((c, i) => b[0x0f + i] = c); b[0x20] = 0x00; b[0x21] = 0x01; b[0x22] = 0x00; b[0x23] = 0xb4; b[0x24] = 0x01; b[0x28] = 0x0a; return dvOf(0xa3, b, 49); }
      if (id === 0x81) return dvOf(0x81, [1, 2, 3, 4, 5, 6], 7);
      if (id === 0x12) return dvOf(0x12, [0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 8, 0x25, 0, 1, 2, 3, 4, 5, 6], 16);
      if (id === 0x11) return dvOf(0x11, [sim.nv, 0], 3);
      if (id === 0x91 || id === 0x92) { const c = this.cmd || [0, 1, 1]; const st = id === 0x91 ? (c[0] === 2 ? 2 : 1) : (c[0] === 2 ? 1 : 0xff); return dvOf(id, [c[1], c[2], st], 4); }
      return dvOf(id, [0], 8);
    }
  }
  class FakeDS5 extends FakeDev {
    constructor(edge) { super(0x054c, edge ? 0x0df2 : 0x0ce6, [[0x05, 40], [0x20, 63], [0x80, 63], [0x81, 63], [0x82, 9], [0x83, 63]], [0x02]); this.edge = !!edge; this.last80 = null; this.cal = null; this.endN = 0; sim.mods = { 0: 'locked', 1: 'locked' }; sim.modWrites = 0; }
    _tick() {
      if (sim.script) sim.script(performance.now());
      const d = new Array(63).fill(0); const [lx, ly] = ds5byte('L'), [rx, ry] = ds5byte('R');
      d[0] = lx; d[1] = ly; d[2] = rx; d[3] = ry; d[4] = sim.l2; d[5] = sim.r2; d[7] = 8; d[21] = 0; d[25] = 0x20; d[26] = 0; d[23] = 0;
      const w16 = (i, v) => { v &= 0xFFFF; d[i] = v & 0xff; d[i + 1] = v >> 8; }; w16(25, 8192);
      d[32] = 0x80; d[36] = 0x80; d[52] = 0x18;
      this._emit(0x01, d);
    }
    async sendReport(id, data) { sim.log.push(['out', id, [...data].slice(0, 12)]); }
    async sendFeatureReport(id, data) {
      const a = [...new Uint8Array(data.buffer || data)];
      if (id === 0x80) {
        this.last80 = a.slice(0, 30);
        if (a[0] === 12 && a[1] === 1) { for (let i = 0; i < 12; i++) sim.ft[i] = a[2 + i * 2] | (a[3 + i * 2] << 8); sim.ftWrites = (sim.ftWrites || 0) + 1; if (this.edge && sim.mods[0] === 'unlocked' && sim.mods[1] === 'unlocked' && sim.nv === 0) sim.modWrites++; }
        if (this.edge && a[0] === 21 && a[1] === 6) sim.mods[a[2]] = 'unlocked';
        if (this.edge && a[0] === 21 && a[1] === 4) sim.mods[a[2]] = 'locked';
        if (a[0] === 3 && a[1] === 2) sim.nv = 0; if (a[0] === 3 && a[1] === 1) sim.nv = 1;
      }
      if (id === 0x82) { const same = this.cal && this.cal[0] === 2 && a[0] === 2 && this.cal[2] === a[2] && this.endN === 1; this.endN = a[0] === 2 ? (same ? 2 : 1) : 0; this.cal = a.slice(0, 3); }
      sim.log.push(['set', id, a.slice(0, 6)]);
    }
    async receiveFeatureReport(id) {
      if (id === 0x20) { const b = new Array(63).fill(0); const enc = new TextEncoder(); enc.encode('Jun 10 2024').forEach((c, i) => b[i] = c); enc.encode('12:00:00').forEach((c, i) => b[11 + i] = c); b[24] = 0; b[25] = 0x09; b[27] = 0x01; b[43] = 0x24; b[44] = 0x04; return dvOf(0x20, b, 64); }
      if (id === 0x81) {
        const c = this.last80 || [0, 0];
        if (c[0] === 12 && (c[1] === 2 || c[1] === 4)) { const b = [12, c[1], 2]; for (const v of sim.ft) b.push(v & 0xff, v >> 8); return dvOf(0x81, b, 64); }
        if (c[0] === 3 && c[1] === 3) return dvOf(0x81, [3, 3, 2, sim.nv ? 1 : 0], 64);
        if (c[0] === 1 && c[1] === 19) { const s = [...new TextEncoder().encode('E2105A0123456789X')]; return dvOf(0x81, [1, 19, 2, ...s], 64); }
        if (c[0] === 9 && c[1] === 2) return dvOf(0x81, [9, 2, 2, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff], 64);
        if (c[0] === 2 && c[1] === 6) return dvOf(0x81, [2, 6, 2, 0x10, 0x0f], 64);
        if (c[0] === 21 && c[1] === 34) { const b = new Array(62).fill(0); b[0] = 21; b[1] = 34; b[2] = 2; [...new TextEncoder().encode(c[2] ? 'TMR-L-0000000001' : 'TMR-R-0000000002')].forEach((x, i) => b[20 + i] = x); return dvOf(0x81, b, 64); }
        if (c[0] === 21 && (c[1] === 6 || c[1] === 4)) return dvOf(0x81, [21, c[1], 2], 64);
        return dvOf(0x81, [c[0], c[1], 2], 64);
      }
      if (id === 0x83) { const c = this.cal || [1, 1, 1]; const st = c[0] === 2 ? (this.edge ? (this.endN === 1 ? 1 : 3) : 2) : 1; return dvOf(0x83, [c[1], c[2], st], 64); }
      return dvOf(id, [0], 8);
    }
  }
  // ---- Switch Pro ----
  const spi = new Uint8Array(0x10000).fill(0xFF);
  const pk = (a, b) => [a & 0xFF, ((a >> 8) & 0x0F) | ((b & 0x0F) << 4), (b >> 4) & 0xFF];
  spi.set([...pk(1500, 1500), ...pk(2000, 2050), ...pk(1450, 1450)], 0x603D); // L: max sopra, centro, min sotto
  spi.set([...pk(2060, 1990), ...pk(1400, 1400), ...pk(1500, 1500)], 0x6046); // R: centro, min, max
  sim.spi = spi;
  class FakeSwitch extends FakeDev {
    constructor() { super(0x057e, 0x2009, [], [0x01, 0x10, 0x80]); this.mode = 0x3F; }
    _tick() {
      if (sim.script) sim.script(performance.now());
      if (this.mode !== 0x30) return;
      if ((this._n = (this._n || 0) + 1) % 2) return; // ~125 Hz
      this._emit(0x30, this._state(new Array(48).fill(0)));
    }
    _state(d) {
      d[1] = 0x90; const b = sim.btn;
      d[2] = (b.y ? 1 : 0) | (b.x ? 2 : 0) | (b.b ? 4 : 0) | (b.a ? 8 : 0) | (b.r ? 0x40 : 0) | (b.zr ? 0x80 : 0);
      const raw = (s, cx, cy) => { const p = phys(s); return [Math.round(cx + p.x * 1600 + gauss() * 3), Math.round(cy - p.y * 1600 + gauss() * 3)].map(v => Math.max(0, Math.min(4095, v))); };
      const [lx, ly] = raw('L', 2030, 2010), [rx, ry] = raw('R', 2070, 1985);
      const p12 = (x, y) => [x & 0xFF, ((x >> 8) & 0x0F) | ((y & 0x0F) << 4), (y >> 4) & 0xFF];
      d.splice(5, 3, ...p12(lx, ly)); d.splice(8, 3, ...p12(rx, ry));
      const w16 = (i, v) => { v &= 0xFFFF; d[i] = v & 0xff; d[i + 1] = v >> 8; }; w16(16, 4096);
      return d;
    }
    async sendReport(id, data) {
      const a = [...data]; sim.log.push(['out', id, a.slice(0, 16)]);
      if (id !== 0x01) return;
      const sc = a[9], args = a.slice(10); const r = this._state(new Array(48).fill(0)); r[12] = 0x80; r[13] = sc;
      if (sc === 0x03) this.mode = args[0];
      if (sc === 0x02) { r[14] = 4; r[15] = 0x33; r[16] = 3; r.splice(18, 6, 1, 2, 3, 4, 5, 6); }
      if (sc === 0x10) { const ad = args[0] | (args[1] << 8), n = args[4]; r.splice(14, 5, args[0], args[1], args[2], args[3], n); r.splice(19, n, ...spi.slice(ad, ad + n)); }
      if (sc === 0x11) { const ad = args[0] | (args[1] << 8), n = args[4]; spi.set(args.slice(5, 5 + n), ad); r[14] = 0; sim.log.push(['spiw', ad.toString(16), args.slice(5, 5 + n)]); }
      setTimeout(() => this._emit(0x21, r.slice(0, 48)), 8);
    }
  }
  const make = { ds4: () => new FakeDS4(), ds5: () => new FakeDS5(), edge: () => new FakeDS5(true), switch: () => new FakeSwitch() };
  let dev = null; const L = {};
  Object.defineProperty(navigator, 'hid', { configurable: true, value: {
    requestDevice: async () => { dev = make[MODE] ? make[MODE]() : null; window.__dev = dev; return dev ? [dev] : []; },
    getDevices: async () => dev ? [dev] : [],
    addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); }, removeEventListener() { },
    _fire(t, d) { (L[t] || []).forEach(f => f({ device: d })); }
  } });
  // ---- Gamepad (Xbox) ----
  if (MODE === 'xbox') {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { effects: ['dual-rumble', 'trigger-rumble'], playEffect: async (t, o) => { sim.log.push(['vib', t, o]); return 'complete'; }, reset: async () => 'complete' } };
    navigator.getGamepads = () => {
      if (sim.script) sim.script(performance.now());
      const p = (s, k) => sim[s][k] + (s === 'L' ? sim.offL[k] : sim.offR[k]) + gauss() * sim.noise;
      pad.axes = [p('L', 'x'), p('L', 'y'), p('R', 'x'), p('R', 'y')]; pad.buttons[6] = { pressed: sim.l2 > 30, value: sim.l2 / 255 }; pad.buttons[7] = { pressed: sim.r2 > 30, value: sim.r2 / 255 };
      pad.buttons.forEach((b, i) => { if (i !== 6 && i !== 7) { b.pressed = !!sim.btn['b' + i]; b.value = b.pressed ? 1 : 0; } });
      pad.timestamp = performance.now(); return [pad, null, null, null];
    };
  }
  // ---- utilità per gli script di movimento ----
  sim.rotate = (dur = 9000, turns = 3, rad = 1) => { const t0 = performance.now(); sim.script = t => { const k = (t - t0) / dur; if (k > 2) { sim.L = { x: 0, y: 0 }; sim.R = { x: 0, y: 0 }; sim.script = null; return; } const a = (k < 1 ? k : 2 - k) * turns * 2 * Math.PI * (k < 1 ? 1 : 1); const ang = k < 1 ? a : -((k - 1) * turns * 2 * Math.PI); sim.L = { x: rad * Math.cos(ang), y: rad * Math.sin(ang) }; sim.R = { x: rad * Math.cos(ang), y: rad * Math.sin(ang) }; }; };
  sim.follow = (getTarget) => { let ph = 'idle', t1 = 0, tgt = null; sim.script = t => { const g = getTarget(); if (ph === 'idle' && g != null) { tgt = g; ph = 'push'; t1 = t; } if (ph === 'push') { const a = tgt * Math.PI / 180; sim.L = { x: Math.cos(a), y: Math.sin(a) }; sim.R = { x: Math.cos(a), y: Math.sin(a) }; if (t - t1 > 300) { ph = 'rel'; t1 = t; } } if (ph === 'rel') { sim.L = { x: 0, y: 0 }; sim.R = { x: 0, y: 0 }; if (t - t1 > 900) ph = 'idle'; } }; };
})();
