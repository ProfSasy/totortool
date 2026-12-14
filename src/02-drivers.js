/* ============================ DRIVERS ============================ */
/* Frame normalizzato:
   { t, btn:{id:bool}, L:{x,y,rx,ry}, R:{x,y,rx,ry}|null, trig:{L,R,rl,rr}|null,
     imu:{g:[x,y,z] (°/s), a:[x,y,z] (g)}|null, touch:[{active,id,x,y}]|null, bat:{level,charging,full}|null }
   Assi: x positivo = destra, y positivo = giù. Range nominale -1..+1 */

const SONY_BTNS = [
  ['up', '↑', 'croce'], ['down', '↓', 'croce'], ['left', '←', 'croce'], ['right', '→', 'croce'],
  ['cross', '✕', 'azione'], ['circle', '○', 'azione'], ['square', '□', 'azione'], ['triangle', '△', 'azione'],
  ['l1', 'L1', 'dorso'], ['r1', 'R1', 'dorso'], ['l2', 'L2', 'dorso'], ['r2', 'R2', 'dorso'],
  ['l3', 'L3', 'stick'], ['r3', 'R3', 'stick'],
  ['share', 'Share', 'centro'], ['options', 'Options', 'centro'], ['ps', 'PS', 'centro'], ['tpad', 'Touchpad', 'centro'],
];
const NIN_BTNS = [
  ['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→'],
  ['a', 'A'], ['b', 'B'], ['x', 'X'], ['y', 'Y'],
  ['l', 'L'], ['r', 'R'], ['zl', 'ZL'], ['zr', 'ZR'], ['ls', 'L3 (stick)'], ['rs', 'R3 (stick)'],
  ['minus', '−'], ['plus', '+'], ['home', 'Home'], ['capture', 'Cattura'], ['sl', 'SL'], ['sr', 'SR'],
];

class Driver {
  constructor() {
    this.onFrame = null; this.onLost = null;
    this.caps = {}; this.family = 'generic'; this.model = ''; this.name = 'Controller'; this.conn = '';
    this.buttonDefs = []; this.info = []; this.hid = false; this.rawMax = 1;
  }
  emit(f) { if (this.onFrame) this.onFrame(f); }
  async rumble(l, r) { }
  async light(r, g, b) { }
  async playerLeds(mask) { }
  async muteLed(s) { }
  async trigFx(left, right) { }
  async close() { }
}

/* ---------------- HID base ---------------- */
class HIDDriver extends Driver {
  constructor(dev) { super(); this.dev = dev; this.hid = true; this._lostHandler = null; Diag.wrapDevice(dev); }
  featSize(id) {
    for (const c of this.dev.collections) {
      const r = (c.featureReports || []).find(x => x.reportId === id);
      if (r && r.items && r.items[0]) return r.items.reduce((s, it) => s + (it.reportCount * it.reportSize) / 8, 0);
    }
    return 0;
  }
  async sendFeat(id, arr) {
    const n = Math.max(this.featSize(id), arr.length);
    const buf = new Uint8Array(n); buf.set(arr.slice(0, n));
    await this.dev.sendFeatureReport(id, buf);
  }
  async recvFeat(id, ms = 0) { return await withTimeout(this.dev.receiveFeatureReport(id), ms, 'feature 0x' + hx(id)); }
  async openDev() {
    if (!this.dev.opened) await this.dev.open();
    this.dev.oninputreport = e => { if (Diag.on) Diag.log('in', e.reportId, e.data); try { this.parse(e); } catch (err) { console.warn(err); Diag.log('err', e.reportId, null, 'parse: ' + err.message); } };
  }
  async close() {
    try { await this.rumble(0, 0); } catch (e) { }
    this.dev.oninputreport = null;
    try { if (this.dev.opened) await this.dev.close(); } catch (e) { }
  }
}

/* ---------------- Sony shared ---------------- */
function sonyTouch(dv, o) {
  const pts = [];
  for (let i = 0; i < 2; i++) {
    const b = o + i * 4, b0 = dv.getUint8(b), b1 = dv.getUint8(b + 1), b2 = dv.getUint8(b + 2), b3 = dv.getUint8(b + 3);
    pts.push({ active: (b0 & 0x80) === 0, id: b0 & 0x7F, x: ((b2 & 0x0F) << 8) | b1, y: (b3 << 4) | (b2 >> 4) });
  }
  return pts;
}
function hat(v) { return { up: v === 0 || v === 1 || v === 7, right: v >= 1 && v <= 3, down: v >= 3 && v <= 5, left: v >= 5 && v <= 7 }; }
const sAx = v => (v - 127.5) / 127.5;
const SONY_BOARDS_DS4 = a => a == 0x31 ? 'JDM-001' : a == 0x43 ? 'JDM-011' : a == 0x54 ? 'JDM-030' : (a >= 0x64 && a <= 0x74) ? 'JDM-040' : ((a > 0x80 && a < 0x84) || a == 0x93) ? 'JDM-020' : (a == 0xa4 || a == 0x90 || a == 0xa0) ? 'JDM-050' : a == 0xb0 ? 'JDM-055 (Scuf?)' : a == 0xb4 ? 'JDM-055' : 'sconosciuta';
const SONY_BOARDS_DS5 = a => ({ 3: 'BDM-010', 4: 'BDM-020', 5: 'BDM-030', 6: 'BDM-040', 7: 'BDM-050', 8: 'BDM-050', 9: 'BDM-060R', 0x11: 'BDM-060M', 0x13: 'BDM-060X' }[a] || 'sconosciuta');

class SonyDriver extends HIDDriver {
  constructor(dev) {
    super(dev); this.family = 'sony'; this.rawMax = 255;
    this.out = { rl: 0, rr: 0, r: 0, g: 0, b: 64, player: 0, mute: 0, tl: [0], tr: [0] };
    this.seq = 0; this.nv = null; this.genuine = null;
  }
  async init() {
    await this.openDev();
    // Su Bluetooth la lettura di un feature report abilita il report completo
    this._gotFull = new Promise(res => { this._resFull = res; });
    let ok = await Promise.race([this._gotFull.then(() => true), sleep(700).then(() => false)]);
    if (!ok) { // Bluetooth: leggere il report di calibrazione abilita il report completo
      for (const id of [0x05, 0x02]) {
        if (this.featSize(id) === 0 && this.dev.collections.some(c => (c.featureReports || []).length)) continue;
        try { await this.recvFeat(id, 800); } catch (e) { }
        ok = await Promise.race([this._gotFull.then(() => true), sleep(1500).then(() => false)]);
        if (ok) break;
      }
    }
    if (!this.conn) throw new Error('Nessun dato dal controller. Ricollegalo e riprova.');
    this.caps.calib = this.conn === 'USB';
    try { await this.readInfo(); } catch (e) { console.warn('info', e); this.info.push(['Info', 'non leggibili']); }
    if (this.genuine !== false) { try { await this.sendOut(true); } catch (e) { console.warn(e); } }
  }
  async rumble(l, r) { this.out.rl = l | 0; this.out.rr = r | 0; await this.sendOut(); }
  async light(r, g, b) { Object.assign(this.out, { r, g, b }); await this.sendOut(); }
}

/* ---------------- DualShock 4 ---------------- */
class DS4Driver extends SonyDriver {
  constructor(dev) {
    super(dev); this.model = 'DS4'; this.name = 'DualShock 4' + (dev.productId === 0x05c4 ? ' (1ª gen.)' : dev.productId === 0x09cc ? ' (2ª gen.)' : '');
    this.buttonDefs = SONY_BTNS.map(([id, l, g]) => ({ id, label: l, group: g }));
    this.caps = { rumble: true, light: true, imu: true, touch: true, audioJack: true, stick2: true, trig: true, sonyCalib: true, trigCalib: true };
    this.touchSize = [1920, 942];
  }
  parse(e) {
    const dv = e.data; let o;
    if (e.reportId === 0x01 && dv.byteLength >= 63) { o = 0; if (!this.conn) this.conn = 'USB'; }
    else if (e.reportId === 0x11 && dv.byteLength >= 70) { o = 2; if (!this.conn) this.conn = 'Bluetooth'; }
    else return;
    if (this._resFull) { this._resFull(); this._resFull = null; }
    const u = i => dv.getUint8(o + i), s16 = i => dv.getInt16(o + i, true);
    const b4 = u(4), b5 = u(5), b6 = u(6);
    const btn = Object.assign(hat(b4 & 0x0F), {
      square: !!(b4 & 0x10), cross: !!(b4 & 0x20), circle: !!(b4 & 0x40), triangle: !!(b4 & 0x80),
      l1: !!(b5 & 1), r1: !!(b5 & 2), l2: !!(b5 & 4), r2: !!(b5 & 8), share: !!(b5 & 0x10), options: !!(b5 & 0x20), l3: !!(b5 & 0x40), r3: !!(b5 & 0x80),
      ps: !!(b6 & 1), tpad: !!(b6 & 2)
    });
    const bat = u(29), cable = !!(bat & 0x10), lv = bat & 0x0F;
    this.emit({
      t: now(), btn,
      L: { x: sAx(u(0)), y: sAx(u(1)), rx: u(0), ry: u(1) }, R: { x: sAx(u(2)), y: sAx(u(3)), rx: u(2), ry: u(3) },
      trig: { L: u(7) / 255, R: u(8) / 255, rl: u(7), rr: u(8) },
      imu: { g: [s16(12) / 14.31, s16(14) / 14.31, s16(16) / 14.31], a: [s16(18) / 8192, s16(20) / 8192, s16(22) / 8192] },
      touch: sonyTouch(dv, o + 34),
      bat: { level: cable ? (lv >= 10 ? 100 : lv * 10 + 5) : Math.min(100, lv * 10 + 5), charging: cable && lv <= 10, full: cable && lv === 11, cable }
    });
  }
  async readInfo() {
    const inf = this.info = [];
    inf.push(['Collegamento', this.conn]);
    if (this.conn !== 'USB') { inf.push(['Nota', 'Info complete e calibrazione solo via USB']); return; }
    const v = await this.recvFeat(0xa3, 1500);
    let clone = v.byteLength !== 49 || v.getUint8(0) !== 0xa3;
    const dec = (a, b) => new TextDecoder().decode(v.buffer.slice(a, b)).replace(/\0/g, '').trim();
    const hwMaj = v.getUint16(0x21, true), hwMin = v.getUint16(0x23, true), swMaj = v.getUint32(0x25, true), swMin = v.getUint16(0x29, true);
    if (!clone) { try { await this.recvFeat(0x81, 1000); } catch (e) { clone = true; } }
    this.genuine = !clone;
    inf.push(['Originale', clone ? '✕ PROBABILE CLONE' : '✓ Sony originale']);
    inf.push(['Firmware', dec(1, 0x10) + ' ' + dec(0x10, 0x20)]);
    inf.push(['HW', hx(hwMaj, 4) + ':' + hx(hwMin, 4)]);
    inf.push(['SW', hx(swMaj, 8) + ':' + hx(swMin, 4)]);
    if (!clone) {
      inf.push(['Scheda', SONY_BOARDS_DS4(hwMin >> 8)]);
      try { const m = await this.recvFeat(0x12, 1000); this.mac = [6, 5, 4, 3, 2, 1].map(i => hx(m.getUint8(i))).join(':'); inf.push(['MAC', this.mac]); } catch (e) { }
      this.nv = await this.nvStatus(); inf.push(['Memoria (NVS)', this.nv.txt]);
    }
    if (clone) this.caps.calib = false;
  }
  async sendOut(init = false) {
    const o = this.out, flags = 0x01 | 0x02;
    const common = [flags, 0, 0, o.rr, o.rl, o.r, o.g, o.b, 0, 0];
    if (this.conn === 'USB') {
      const d = new Uint8Array(31); d.set(common); await this.dev.sendReport(0x05, d);
    } else {
      const rep = new Uint8Array(78); rep[0] = 0x11; rep[1] = 0xC0; rep[2] = 0x00; rep.set(common, 3);
      const c = crc32([0xA2, ...rep.slice(0, 74)]); new DataView(rep.buffer).setUint32(74, c, true);
      await this.dev.sendReport(0x11, rep.slice(1));
    }
  }
  /* --- comandi calibrazione (protocollo DualShock Calibration GUI, MIT) --- */
  async nvStatus() {
    try {
      await this.sendFeat(0x08, [0xff, 0, 12]);
      const d = await this.recvFeat(0x11, 1000); const r = d.getUint8(1);
      return r === 1 ? { locked: true, txt: 'protetta (normale)' } : r === 0 ? { locked: false, txt: 'SBLOCCATA' } : { locked: null, txt: 'sconosciuto (' + r + ')' };
    } catch (e) { return { locked: null, txt: 'errore lettura' }; }
  }
  async nvLock() { await this.sendFeat(0xa0, [10, 1, 0]); }
  async nvUnlock() { await this.sendFeat(0xa0, [10, 2, 0x3e, 0x71, 0x7f, 0x89]); }
  async savePermanent() { await this.nvUnlock(); await this.nvLock(); this.nv = await this.nvStatus(); }
  async reboot() { try { await this.sendFeat(0xa0, [4, 1, 0]); } catch (e) { } }
  async _cmd(arr, e91, e92) {
    await this.sendFeat(0x90, arr); await sleep(200);
    const a = await this.recvFeat(0x91, 1500), b = await this.recvFeat(0x92, 1500);
    const d1 = a.byteLength >= 4 ? a.getUint32(0, false) : -1, d2 = b.byteLength >= 4 ? b.getUint32(0, false) : -1;
    if ((e91 != null && d1 !== e91) || (e92 != null && d2 !== e92)) throw new Error('Risposta inattesa dal controller: ' + hx(d1, 8) + ' / ' + hx(d2, 8));
  }
  centerBegin() { return this._cmd([1, 1, 1], 0x91010101, 0x920101ff); }
  centerSample() { return this._cmd([3, 1, 1], 0x91010101, 0x920101ff); }
  centerEnd() { return this._cmd([2, 1, 1], 0x91010102, 0x92010101); }
  rangeBegin() { return this._cmd([1, 1, 2], 0x91010201, 0x920102ff); }
  rangeEnd() { return this._cmd([2, 1, 2], 0x91010202, 0x92010201); }
  /* grilletti (beta, ds4-tools di the_al) */
  async trigBegin() { await this.sendFeat(0x90, [1, 3, 0, 3]); await sleep(150); }
  async trigSample(pos, side) { await this.sendFeat(0x90, [3, 3, pos, side]); await sleep(150); }
  async trigEnd() { await this.sendFeat(0x90, [2, 3, 0, 3]); await sleep(200); }
}

/* ---------------- DualSense / Edge ---------------- */
const DS5_COLORS = { '00': 'Bianco', '01': 'Midnight Black', '02': 'Cosmic Red', '03': 'Nova Pink', '04': 'Galactic Purple', '05': 'Starlight Blue', '06': 'Grey Camouflage', '07': 'Volcanic Red', '08': 'Sterling Silver', '09': 'Cobalt Blue', '10': 'Chroma Teal', '11': 'Chroma Indigo', '12': 'Chroma Pearl', '30': '30th Anniversary' };
class DS5Driver extends SonyDriver {
  constructor(dev) {
    super(dev); this.edge = dev.productId === 0x0df2; this.model = this.edge ? 'DS5E' : 'DS5'; this.name = this.edge ? 'DualSense Edge' : 'DualSense';
    this.buttonDefs = SONY_BTNS.map(([id, l, g]) => ({ id, label: id === 'share' ? 'Create' : l, group: g })).concat([{ id: 'mute', label: 'Mute', group: 'centro' }]);
    if (this.edge) this.buttonDefs.push({ id: 'fnl', label: 'Fn sx', group: 'retro' }, { id: 'fnr', label: 'Fn dx', group: 'retro' }, { id: 'bl', label: 'Paletta sx', group: 'retro' }, { id: 'br', label: 'Paletta dx', group: 'retro' });
    this.caps = { rumble: true, light: true, player: true, mute: true, adaptive: true, imu: true, touch: true, audioJack: true, speaker: true, mic: true, stick2: true, trig: true, sonyCalib: true, finetune: true };
    this.touchSize = [1920, 1080];
    this._chan = Promise.resolve();
  }
  parse(e) {
    const dv = e.data; let o;
    if (e.reportId === 0x01 && dv.byteLength >= 63) { o = 0; if (!this.conn) this.conn = 'USB'; }
    else if (e.reportId === 0x31 && dv.byteLength >= 70) { o = 1; if (!this.conn) this.conn = 'Bluetooth'; }
    else return;
    if (this._resFull) { this._resFull(); this._resFull = null; }
    const u = i => dv.getUint8(o + i), s16 = i => dv.getInt16(o + i, true);
    const b7 = u(7), b8 = u(8), b9 = u(9);
    const btn = Object.assign(hat(b7 & 0x0F), {
      square: !!(b7 & 0x10), cross: !!(b7 & 0x20), circle: !!(b7 & 0x40), triangle: !!(b7 & 0x80),
      l1: !!(b8 & 1), r1: !!(b8 & 2), l2: !!(b8 & 4), r2: !!(b8 & 8), share: !!(b8 & 0x10), options: !!(b8 & 0x20), l3: !!(b8 & 0x40), r3: !!(b8 & 0x80),
      ps: !!(b9 & 1), tpad: !!(b9 & 2), mute: !!(b9 & 4)
    });
    if (this.edge) Object.assign(btn, { fnl: !!(b9 & 0x10), fnr: !!(b9 & 0x20), bl: !!(b9 & 0x40), br: !!(b9 & 0x80) });
    const bat = u(52), st = bat >> 4, lv = bat & 0x0F;
    this.emit({
      t: now(), btn,
      L: { x: sAx(u(0)), y: sAx(u(1)), rx: u(0), ry: u(1) }, R: { x: sAx(u(2)), y: sAx(u(3)), rx: u(2), ry: u(3) },
      trig: { L: u(4) / 255, R: u(5) / 255, rl: u(4), rr: u(5) },
      imu: { g: [s16(15) / 14.31, s16(17) / 14.31, s16(19) / 14.31], a: [s16(21) / 8192, s16(23) / 8192, s16(25) / 8192] },
      touch: sonyTouch(dv, o + 32),
      bat: { level: st === 2 ? 100 : Math.min(100, lv * 10 + 5), charging: st === 1, full: st === 2, cable: st === 1 || st === 2, err: st > 2 }
    });
  }
  chan(fn) { const r = this._chan.then(fn); this._chan = r.catch(() => { }); return r; }
  async testCmd(dev, act, len) {
    return this.chan(async () => {
      await this.sendFeat(0x80, [dev, act]);
      for (let i = 0; i < 6; i++) {
        const v = await this.recvFeat(0x81, 1000);
        if (v.getUint8(1) === dev && v.getUint8(2) === act && v.getUint8(3) === 2) return v.buffer.slice(4, 4 + len);
        await sleep(10);
      }
      return null;
    });
  }
  async readInfo() {
    const inf = this.info = [];
    inf.push(['Collegamento', this.conn]);
    if (this.conn !== 'USB') { inf.push(['Nota', 'Info complete e calibrazione solo via USB']); return; }
    const v = await this.recvFeat(0x20, 1500);
    if (v.getUint8(0) !== 0x20 || v.byteLength !== 64) { inf.push(['Info', 'risposta non valida']); this.genuine = false; this.caps.calib = false; return; }
    const td = (a, b) => new TextDecoder().decode(v.buffer.slice(a, b)).replace(/\0/g, '').trim();
    const date = td(1, 12), time = td(12, 20), hw = v.getUint32(24, true), fw = v.getUint32(28, true), upd = v.getUint16(44, true);
    let serial = null;
    try { const s = await this.testCmd(1, 19, 17); if (s) serial = new TextDecoder().decode(s).replace(/\0/g, ''); } catch (e) { }
    let clone = parseInt(date.slice(-4), 10) > new Date().getFullYear();
    let ft = null; try { ft = await this.readFinetune(); } catch (e) { }
    if (!ft && !this.edge) clone = true;
    this.genuine = !clone;
    inf.push(['Originale', clone ? '✕ PROBABILE CLONE' : '✓ Sony originale']);
    if (serial) { this.serial = serial; inf.push(['Seriale', serial]); inf.push(['Colore', DS5_COLORS[serial.slice(4, 6)] || 'codice ' + serial.slice(4, 6)]); }
    if (!this.edge) inf.push(['Scheda', SONY_BOARDS_DS5((hw >> 8) & 0xff)]);
    inf.push(['Firmware', date + ' ' + time]);
    inf.push(['FW / Update', hx(fw, 8) + ' / ' + hx(upd, 4)]);
    try { const m = await this.chan(async () => { await this.sendFeat(0x80, [9, 2]); return await this.recvFeat(0x81, 1000); }); this.mac = [9, 8, 7, 6, 5, 4].map(i => hx(m.getUint8(i))).join(':'); inf.push(['MAC', this.mac]); } catch (e) { }
    try { const b = await this.testCmd(2, 6, 2); const mv = b ? new DataView(b).getUint16(0, true) : 0; if (mv) inf.push(['Tensione batteria', (mv / 1000).toFixed(2) + ' V']); } catch (e) { }
    if (this.edge) {
      try {
        const bc = await this.chan(async () => { const r = []; for (const i of [0, 1]) { await this.sendFeat(0x80, [21, 34, i]); await sleep(100); const d = await this.recvFeat(0x81, 1000); r.push(new TextDecoder().decode(d.buffer.slice(21, 38)).replace(/\0/g, '').trim()); } return r; });
        inf.push(['Modulo stick sx', bc[1] || 'sconosciuto'], ['Modulo stick dx', bc[0] || 'sconosciuto']);
      } catch (e) { inf.push(['Moduli stick', 'non leggibili']); }
    }
    this.nv = await this.nvStatus(); inf.push(['Memoria (NVS)', this.nv.txt]);
    if (clone) this.caps.calib = false;
  }
  async sendOut(init = false) {
    const o = this.out, c = new Uint8Array(47);
    c[0] = 0x01 | 0x02 | 0x04 | 0x08; // vibrazione compatibile + selezione haptics + grilletti dx/sx
    c[1] = 0x01 | 0x04 | 0x10;       // LED mute + barra luminosa + indicatori giocatore
    c[2] = o.rr; c[3] = o.rl; c[8] = o.mute;
    c.set(o.tr.slice(0, 11), 10); c.set(o.tl.slice(0, 11), 21);
    if (init) { c[38] = 0x02; c[41] = 0x02; c[1] |= 0x40; } // rilascio controllo barra luminosa (come driver Linux)
    c[43] = o.player; c[44] = o.r; c[45] = o.g; c[46] = o.b;
    if (this.conn === 'USB') await this.dev.sendReport(0x02, c);
    else {
      const rep = new Uint8Array(78); rep[0] = 0x31; rep[1] = (this.seq++ & 0x0F) << 4; rep[2] = 0x10; rep.set(c, 3);
      new DataView(rep.buffer).setUint32(74, crc32([0xA2, ...rep.slice(0, 74)]), true);
      await this.dev.sendReport(0x31, rep.slice(1));
    }
  }
  async playerLeds(m) { this.out.player = m & 31; await this.sendOut(); }
  async muteLed(s) { this.out.mute = s; await this.sendOut(); }
  async trigFx(l, r) { if (l) this.out.tl = l; if (r) this.out.tr = r; await this.sendOut(); }
  /* --- calibrazione --- */
  async nvStatus() {
    try {
      const d = await this.chan(async () => { await this.sendFeat(0x80, [3, 3]); return await this.recvFeat(0x81, 1000); });
      const r = d.getUint32(1, false);
      if (r === 0x03030201) return { locked: true, txt: 'protetta (normale)' };
      if (r === 0x03030200) return { locked: false, txt: 'SBLOCCATA' };
      if (r === 0x15010100) return { locked: null, txt: 'riavvio richiesto' };
      return { locked: null, txt: 'sconosciuto (' + hx(r, 8) + ')' };
    } catch (e) { return { locked: null, txt: 'errore lettura' }; }
  }
  async nvLock() { await this.chan(async () => { await this.sendFeat(0x80, [3, 1]); await this.recvFeat(0x81, 1000); }); }
  async nvUnlock() { await this.chan(async () => { await this.sendFeat(0x80, [3, 2, 101, 50, 64, 12]); await this.recvFeat(0x81, 1000); }); }
  async savePermanent(progress) {
    if (!this.edge) { await this.nvUnlock(); await this.nvLock(); this.nv = await this.nvStatus(); return; }
    // DualSense Edge: la calibrazione vive nei moduli stick (procedura di DualShock Calibration GUI)
    const p = v => progress && progress(v);
    p(5); await sleep(100);
    await this.edgeModule(0, 'unlock'); p(15); await this.edgeModule(1, 'unlock'); p(30);
    await this.nvUnlock(); await sleep(50); p(45);
    const data = await this.readFinetune(); if (!data) throw new Error('Impossibile leggere i dati degli stick');
    await sleep(50); p(60); await this.writeFinetune(data); await sleep(100);
    await this.edgeModule(0, 'lock'); p(80); await this.edgeModule(1, 'lock'); p(95);
    await sleep(100); await this.nvLock(); await sleep(250); p(100);
    this.nv = await this.nvStatus();
  }
  async edgeModule(i, act) {
    const [cmd, arg, exp] = act === 'unlock' ? [6, 11, [21, 6, 2]] : [4, 8, [21, 4, 2]];
    await this.chan(async () => {
      await this.sendFeat(0x80, [21, cmd, i, arg]); await sleep(200);
      for (let a = 0; a < 10; a++) { const d = await this.recvFeat(0x81, 1000); if (exp.every((b, k) => d.getUint8(1 + k) === b)) return; await sleep(50); }
      throw new Error(`Impossibile ${act === 'unlock' ? 'sbloccare' : 'bloccare'} il modulo ${i ? 'destro' : 'sinistro'}: controlla il ponticello (jumper) sul modulo.`);
    });
  }
  async reboot() { try { await this.sendFeat(0x80, [1, 1]); } catch (e) { } }
  async _cmd(arr, exp) {
    await this.sendFeat(0x82, arr); await sleep(80);
    const d = await this.recvFeat(0x83, 1500); const r = d.getUint32(0, false);
    if (!(Array.isArray(exp) ? exp.includes(r) : r === exp)) throw new Error('Risposta inattesa dal controller: ' + hx(r, 8));
  }
  centerBegin() { return this._cmd([1, 1, 1], 0x83010101); }
  centerSample() { return this._cmd([3, 1, 1], 0x83010101); }
  async centerEnd() { if (!this.edge) return this._cmd([2, 1, 1], 0x83010102); await this._cmd([2, 1, 1], 0x83010101); await this._cmd([2, 1, 1], [0x83010103, 0x83010312]); }
  rangeBegin() { return this._cmd([1, 1, 2], 0x83010201); }
  async rangeEnd() { if (!this.edge) return this._cmd([2, 1, 2], 0x83010202); await this._cmd([2, 1, 2], 0x83010201); await this._cmd([2, 1, 2], 0x83010203); }
  /* fine-tuning: 12 valori a 16 bit  LL LT RL RT LR LB RR RB LX LY RX RY */
  async readFinetune() {
    return this.chan(async () => {
      await this.sendFeat(0x80, [12, this.edge ? 4 : 2]); await sleep(100);
      const d = await this.recvFeat(0x81, 1000);
      if (d.getUint8(0) !== 0x81 || d.getUint8(1) !== 12 || (d.getUint8(2) !== 2 && d.getUint8(2) !== 4) || d.getUint8(3) !== 2) return null;
      return Array.from({ length: 12 }, (_, i) => d.getUint16(4 + i * 2, true));
    });
  }
  async writeFinetune(vals) {
    const pkg = [12, 1]; for (const v of vals) { const c = clamp(Math.round(v), 0, 65535); pkg.push(c & 0xff, c >> 8); }
    await this.chan(() => this.sendFeat(0x80, pkg));
  }
}

/* ---------------- Nintendo Switch Pro / Joy-Con ---------------- */
function sw12(b, i) { return [b[i] | ((b[i + 1] & 0x0F) << 8), (b[i + 1] >> 4) | (b[i + 2] << 4)]; }
function pack12(a, b) { a = clamp(Math.round(a), 0, 4095); b = clamp(Math.round(b), 0, 4095); return [a & 0xFF, ((a >> 8) & 0x0F) | ((b & 0x0F) << 4), (b >> 4) & 0xFF]; }
const SWCAL = {
  decL(b) { const [xp, yp] = sw12(b, 0), [cx, cy] = sw12(b, 3), [xn, yn] = sw12(b, 6); return { cx, cy, xp, yp, xn, yn }; },
  decR(b) { const [cx, cy] = sw12(b, 0), [xn, yn] = sw12(b, 3), [xp, yp] = sw12(b, 6); return { cx, cy, xp, yp, xn, yn }; },
  encL(c) { return [...pack12(c.xp, c.yp), ...pack12(c.cx, c.cy), ...pack12(c.xn, c.yn)]; },
  encR(c) { return [...pack12(c.cx, c.cy), ...pack12(c.xn, c.yn), ...pack12(c.xp, c.yp)]; },
  valid(c) { return c && c.cx > 500 && c.cx < 3600 && c.cy > 500 && c.cy < 3600 && c.xp > 200 && c.xn > 200 && c.yp > 200 && c.yn > 200 && c.xp < 3000 && c.xn < 3000 && c.yp < 3000 && c.yn < 3000; },
  def() { return { cx: 2048, cy: 2048, xp: 1400, xn: 1400, yp: 1400, yn: 1400 }; }
};
function swRumbleBytes(lf, hf, amp) {
  lf = clamp(lf, 40.875885, 626.286133); hf = clamp(hf, 81.75177, 1252.572266); amp = clamp(amp, 0, 1);
  hf = (Math.round(32 * Math.log2(hf * 0.1)) - 0x60) * 4; lf = Math.round(32 * Math.log2(lf * 0.1)) - 0x40;
  let ha; if (amp === 0) ha = 0; else if (amp < 0.117) ha = (Math.log2(amp * 1000) * 32 - 0x60) / (5 - amp ** 2) - 1; else if (amp < 0.23) ha = Math.log2(amp * 1000) * 32 - 0x60 - 0x5c; else ha = (Math.log2(amp * 1000) * 32 - 0x60) * 2 - 0xf6;
  let la = Math.round(ha) * 0.5; const par = la % 2; if (par > 0) --la; la = la >> 1; la += 0x40; if (par > 0) la |= 0x8000;
  const d = [hf & 0xff, (Math.round(ha) + ((hf >>> 8) & 0xff)) & 0xff, (lf + ((la >>> 8) & 0xff)) & 0xff, la & 0xff];
  return amp === 0 ? [0x00, 0x01, 0x40, 0x40] : d;
}
class SwitchDriver extends HIDDriver {
  constructor(dev) {
    super(dev); this.family = 'nintendo'; this.rawMax = 4095; this.cnt = 0; this.pending = null;
    const p = dev.productId; this.kind = p === 0x2006 ? 'JL' : p === 0x2007 ? 'JR' : 'PRO';
    this.model = 'NS-' + this.kind; this.name = { JL: 'Joy-Con (L)', JR: 'Joy-Con (R)', PRO: 'Switch Pro Controller' }[this.kind];
    const skip = this.kind === 'JL' ? ['a', 'b', 'x', 'y', 'r', 'zr', 'rs', 'plus', 'home'] : this.kind === 'JR' ? ['up', 'down', 'left', 'right', 'l', 'zl', 'ls', 'minus', 'capture'] : ['sl', 'sr'];
    this.buttonDefs = NIN_BTNS.filter(([id]) => !skip.includes(id)).map(([id, label]) => ({ id, label }));
    this.caps = { rumble: true, player: true, imu: true, stick2: this.kind === 'PRO', trig: false, trigDigital: true, swCalib: true };
    this.cal = { L: SWCAL.def(), R: SWCAL.def() }; this.factory = {}; this.user = {};
    this.rum = [0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40];
  }
  async init() {
    await this.openDev();
    const usb = this.dev.collections.some(c => (c.outputReports || []).some(r => r.reportId === 0x80));
    this.conn = usb ? 'USB' : 'Bluetooth';
    if (usb) { for (const c of [0x02, 0x04]) { try { await this.dev.sendReport(0x80, new Uint8Array([c])); } catch (e) { } await sleep(120); } }
    await this.sub(0x03, [0x30]).catch(() => this.sub(0x03, [0x30]));
    const di = await this.sub(0x02, []).catch(() => null);
    await this.sub(0x40, [0x01]).catch(() => { });
    await this.sub(0x48, [0x01]).catch(() => { });
    await this.sub(0x30, [0x01]).catch(() => { });
    this.info = [['Collegamento', this.conn]];
    if (di) {
      const fw = di[14] + '.' + hx(di[15]); this.info.push(['Firmware', fw]);
      this.info.push(['Tipo', { 1: 'Joy-Con L', 2: 'Joy-Con R', 3: 'Pro Controller' }[di[16]] || 'sconosciuto (' + di[16] + ')']);
      this.mac = [...di.slice(18, 24)].map(b => hx(b)).join(':'); this.info.push(['MAC', this.mac]);
    }
    await this.loadCal();
  }
  async loadCal() {
    try {
      const f = await this.spiRead(0x603D, 18);
      this.factory = { L: SWCAL.decL(f.slice(0, 9)), R: SWCAL.decR(f.slice(9, 18)) };
      const u = await this.spiRead(0x8010, 22);
      this.userRaw = [...u];
      this.user = {
        L: u[0] === 0xB2 && u[1] === 0xA1 ? SWCAL.decL(u.slice(2, 11)) : null,
        R: u[11] === 0xB2 && u[12] === 0xA1 ? SWCAL.decR(u.slice(13, 22)) : null
      };
      for (const s of ['L', 'R']) this.cal[s] = SWCAL.valid(this.user[s]) ? this.user[s] : SWCAL.valid(this.factory[s]) ? this.factory[s] : SWCAL.def();
      this.calSrc = { L: SWCAL.valid(this.user.L) ? 'utente' : SWCAL.valid(this.factory.L) ? 'fabbrica' : 'predefinita', R: SWCAL.valid(this.user.R) ? 'utente' : SWCAL.valid(this.factory.R) ? 'fabbrica' : 'predefinita' };
      this.info = this.info.filter(r => !r[0].startsWith('Calibrazione'));
      if (this.kind !== 'JR') this.info.push(['Calibrazione sx', this.calSrc.L]);
      if (this.kind !== 'JL') this.info.push(['Calibrazione dx', this.calSrc.R]);
      this.spiOk = true;
    } catch (e) { console.warn('SPI', e); this.spiOk = false; this.info.push(['Calibrazione', 'non leggibile (clone?)']); }
  }
  sendSub(id, args) {
    const d = new Uint8Array(48); d[0] = this.cnt++ & 0x0F; d.set(this.rum, 1); d[9] = id; d.set(args, 10);
    return this.dev.sendReport(0x01, d);
  }
  async sub(id, args, ms = 700) {
    for (let a = 0; a < 3; a++) {
      const p = new Promise((res, rej) => { this.pending = { id, res }; setTimeout(() => rej(new Error('timeout subcmd 0x' + hx(id))), ms); }); p.catch(() => { });
      try { await this.sendSub(id, args); return await p; } catch (e) { if (a === 2) throw e; }
      finally { this.pending = null; }
    }
  }
  async spiRead(addr, len) {
    const r = await this.sub(0x10, [addr & 0xFF, (addr >> 8) & 0xFF, (addr >> 16) & 0xFF, (addr >> 24) & 0xFF, len]);
    const ra = r[14] | (r[15] << 8) | (r[16] << 16) | (r[17] << 24);
    if (ra !== addr) throw new Error('SPI: indirizzo errato');
    return r.slice(19, 19 + len);
  }
  async spiWrite(addr, bytes) {
    const r = await this.sub(0x11, [addr & 0xFF, (addr >> 8) & 0xFF, (addr >> 16) & 0xFF, (addr >> 24) & 0xFF, bytes.length, ...bytes], 1200);
    if (r[14] !== 0) throw new Error('SPI: scrittura rifiutata (' + r[14] + ')');
  }
  parse(e) {
    const d = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    if (e.reportId === 0x21 && this.pending && d[13] === this.pending.id) { this.pending.res(d); }
    if (e.reportId !== 0x30 && e.reportId !== 0x21) return;
    const r = d[2], s = d[3], l = d[4];
    const btn = {
      y: !!(r & 1), x: !!(r & 2), b: !!(r & 4), a: !!(r & 8), r: !!(r & 0x40), zr: !!(r & 0x80),
      minus: !!(s & 1), plus: !!(s & 2), rs: !!(s & 4), ls: !!(s & 8), home: !!(s & 0x10), capture: !!(s & 0x20),
      down: !!(l & 1), up: !!(l & 2), right: !!(l & 4), left: !!(l & 8), l: !!(l & 0x40), zl: !!(l & 0x80),
      sl: !!((r | l) & 0x20), sr: !!((r | l) & 0x10)
    };
    const [lx, ly] = sw12(d, 5), [rx, ry] = sw12(d, 8);
    const nm = (c, x, y) => { const dx = x - c.cx, dy = y - c.cy; return { x: clamp(dx >= 0 ? dx / c.xp : dx / c.xn, -1, 1), y: clamp(-(dy >= 0 ? dy / c.yp : dy / c.yn), -1, 1), rx: x, ry: y }; };
    const bl = d[1] >> 4;
    const f = {
      t: now(), btn,
      L: this.kind === 'JR' ? nm(this.cal.R, rx, ry) : nm(this.cal.L, lx, ly),
      R: this.kind === 'PRO' ? nm(this.cal.R, rx, ry) : null,
      trig: { L: btn.zl ? 1 : 0, R: btn.zr ? 1 : 0, rl: btn.zl ? 255 : 0, rr: btn.zr ? 255 : 0, digital: true },
      imu: null, touch: null,
      bat: { level: Math.round((bl >> 1) / 4 * 100), charging: !!(bl & 1), full: false }
    };
    if (e.reportId === 0x30 && d.length >= 24) {
      const dv = new DataView(d.buffer, d.byteOffset, d.byteLength), s16 = i => dv.getInt16(i, true);
      f.imu = { a: [s16(12) * 0.000244, s16(14) * 0.000244, s16(16) * 0.000244], g: [s16(18) * 0.06103, s16(20) * 0.06103, s16(22) * 0.06103] };
    }
    this.emit(f);
  }
  async rumble(l, r) {
    const amp = Math.max(l, r) / 255;
    const b = amp > 0 ? swRumbleBytes(l >= r ? 160 : 320, l >= r ? 320 : 640, amp) : [0x00, 0x01, 0x40, 0x40];
    this.rum = [...b, ...b];
    const d = new Uint8Array(9); d[0] = this.cnt++ & 0x0F; d.set(this.rum, 1);
    await this.dev.sendReport(0x10, d);
  }
  async playerLeds(m) { await this.sub(0x30, [m & 0x0F]).catch(() => { }); }
  async writeUserCal(side, c) {
    const base = side === 'L' ? 0x8010 : 0x801B;
    const data = side === 'L' ? SWCAL.encL(c) : SWCAL.encR(c);
    await this.spiWrite(base + 2, data);
    await this.spiWrite(base, [0xB2, 0xA1]);
    const chk = await this.spiRead(base, 11);
    if (chk[0] !== 0xB2 || chk[1] !== 0xA1 || data.some((v, i) => chk[2 + i] !== v)) throw new Error('Verifica dopo scrittura fallita');
  }
  async eraseUserCal(side) { await this.spiWrite(side === 'L' ? 0x8010 : 0x801B, [0xFF, 0xFF]); }
  async eraseUserImu() { await this.spiWrite(0x8026, [0xFF, 0xFF]); } // calibrazione utente dei sensori di movimento
  async writeRawUser(bytes22) { await this.spiWrite(0x8010, bytes22.slice(0, 22)); }
}

/* ---------------- Gamepad API (Xbox, generici, fallback) ---------------- */
const GP_NAMES = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→', 'Xbox', 'Share'],
  sony: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS', 'Touchpad'],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L3', 'R3', '↑', '↓', '←', '→', 'Home', 'Cattura'],
  generic: ['Sud (A)', 'Est (B)', 'Ovest (X)', 'Nord (Y)', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Home', 'Extra']
};
function gpFamily(id) {
  if (/045e|xbox|xinput|microsoft/i.test(id)) return 'xbox';
  if (/057e|nintendo|pro controller|joy-con/i.test(id)) return 'nintendo';
  if (/054c|playstation|dualshock|dualsense|wireless controller/i.test(id)) return 'sony';
  return 'generic';
}
class GamepadDriver extends Driver {
  constructor(index) {
    super(); this.idx = index; const gp = navigator.getGamepads()[index];
    this.gid = gp.id; this.family = gpFamily(gp.id); this.std = gp.mapping === 'standard';
    this.name = gp.id.replace(/\(.*?(Vendor|STANDARD).*?\)/ig, '').trim() || 'Gamepad';
    this.model = 'GP'; this.conn = 'Gamepad API'; this.rawMax = 1;
    const names = GP_NAMES[this.family];
    this.buttonDefs = gp.buttons.map((b, i) => ({ id: 'b' + i, label: this.std && names[i] ? names[i] : 'Tasto ' + i, small: 'n.' + i }));
    const va = gp.vibrationActuator;
    this.caps = { rumble: !!va, trigRumble: !!(va && va.effects && va.effects.includes('trigger-rumble')), stick2: gp.axes.length >= 4, trig: this.std && gp.buttons.length > 7 };
    this.info = [['Collegamento', 'Gamepad API'], ['Mappatura', this.std ? 'standard' : 'non standard'], ['Assi / tasti', gp.axes.length + ' / ' + gp.buttons.length], ['ID', gp.id]];
    this.lastTs = -1; this.timer = null;
  }
  async init() { this.timer = setInterval(() => this.poll(), 3); }
  poll() {
    const gp = navigator.getGamepads()[this.idx];
    if (!gp || !gp.connected) { if (this.onLost) this.onLost(); return; }
    if (gp.timestamp === this.lastTs) return; this.lastTs = gp.timestamp;
    if (Diag.on) Diag.log('gp', this.idx, JSON.stringify({ a: gp.axes.map(v => +v.toFixed(4)), b: gp.buttons.map(b => b.value ? +b.value.toFixed(3) : 0) }));
    const btn = {}; gp.buttons.forEach((b, i) => btn['b' + i] = b.pressed);
    const ax = i => gp.axes[i] || 0;
    this.emit({
      t: now(), btn,
      L: { x: ax(0), y: ax(1), rx: ax(0), ry: ax(1) },
      R: gp.axes.length >= 4 ? { x: ax(2), y: ax(3), rx: ax(2), ry: ax(3) } : null,
      trig: this.caps.trig ? { L: gp.buttons[6].value, R: gp.buttons[7].value, rl: Math.round(gp.buttons[6].value * 255), rr: Math.round(gp.buttons[7].value * 255) } : null,
      imu: null, touch: null, bat: null
    });
  }
  async rumble(l, r, ms = 5000) {
    const gp = navigator.getGamepads()[this.idx]; const va = gp && gp.vibrationActuator; if (!va) return;
    try { if (l === 0 && r === 0) await va.reset(); else va.playEffect('dual-rumble', { duration: ms, strongMagnitude: l / 255, weakMagnitude: r / 255 }); } catch (e) { }
  }
  async trigRumble(lt, rt, ms = 800) {
    const gp = navigator.getGamepads()[this.idx]; const va = gp && gp.vibrationActuator; if (!va) return;
    try { va.playEffect('trigger-rumble', { duration: ms, leftTrigger: lt, rightTrigger: rt, strongMagnitude: 0, weakMagnitude: 0 }); } catch (e) { }
  }
  async close() { clearInterval(this.timer); await this.rumble(0, 0); }
}

const HID_FILTERS = [
  { vendorId: 0x054c, productId: 0x05c4 }, { vendorId: 0x054c, productId: 0x09cc }, { vendorId: 0x054c, productId: 0x0ba0 },
  { vendorId: 0x054c, productId: 0x0ce6 }, { vendorId: 0x054c, productId: 0x0df2 },
  { vendorId: 0x057e, productId: 0x2009 }, { vendorId: 0x057e, productId: 0x2006 }, { vendorId: 0x057e, productId: 0x2007 },
];
function makeHidDriver(dev) {
  const p = dev.productId;
  if (dev.vendorId === 0x054c && (p === 0x05c4 || p === 0x09cc || p === 0x0ba0)) return new DS4Driver(dev);
  if (dev.vendorId === 0x054c && (p === 0x0ce6 || p === 0x0df2)) return new DS5Driver(dev);
  if (dev.vendorId === 0x057e) return new SwitchDriver(dev);
  throw new Error('Dispositivo non supportato: ' + hx(dev.vendorId, 4) + ':' + hx(p, 4));
}
