/* ============================ ANALISI ============================ */
const DIRS8 = [ // angolo in gradi (y verso il basso), etichetta, freccia
  [270, 'su', '↑'], [315, 'su-destra', '↗'], [0, 'destra', '→'], [45, 'giù-destra', '↘'],
  [90, 'giù', '↓'], [135, 'giù-sinistra', '↙'], [180, 'sinistra', '←'], [225, 'su-sinistra', '↖']
];
const angDeg = (x, y) => (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

class StickTracker {
  constructor(N = 90) { this.N = N; this.reset(); }
  reset() {
    this.circ = new Float32Array(this.N); this.trail = []; this.anoms = []; this.rawX = new Set(); this.rawY = new Set();
    this.hist = []; this.smoothOn = false; this.rot = 0; this.lastAng = null; this.rotCW = 0; this.rotCCW = 0;
    this.rw = { x: [], y: [] }; this.moving = 0; this.reversals = 0; this.q = 4;
  }
  clearCirc() { this.circ.fill(0); this.rot = 0; this.rotCW = 0; this.rotCCW = 0; this.lastAng = null; }
  add(p, t) {
    if (!p) return;
    const r = Math.hypot(p.x, p.y);
    if (r > 0.25) {
      const a = Math.atan2(p.y, p.x), i = ((Math.round(a / (2 * Math.PI) * this.N)) % this.N + this.N) % this.N;
      if (r > this.circ[i]) this.circ[i] = r;
    }
    if (r > 0.7) {
      const ad = angDeg(p.x, p.y);
      if (this.lastAng != null) { let d = ad - this.lastAng; if (d > 180) d -= 360; if (d < -180) d += 360; if (Math.abs(d) < 60) { if (d > 0) this.rotCW += d; else this.rotCCW -= d; } }
      this.lastAng = ad;
    } else this.lastAng = null;
    this.trail.push([p.x, p.y]); if (this.trail.length > 70) this.trail.shift();
    this.rawX.add(p.rx); this.rawY.add(p.ry);
    if (Number.isInteger(p.rx)) for (const [k, v] of [['x', p.rx], ['y', p.ry]]) { // finestre di 12 campioni durante un movimento lento in una direzione
      const w = this.rw[k]; w.push(v); if (w.length > 12) w.shift();
      if (w.length === 12) { const tr = w[11] - w[0]; if (Math.abs(tr) >= this.q && Math.abs(tr) <= this.q * 6) { this.moving++; for (let i = 1; i < 12; i++) { const d = w[i] - w[i - 1]; if (d && Math.sign(d) !== Math.sign(tr)) this.reversals++; } } }
    }
    this.hist.push([t, p.x, p.y]); if (this.hist.length > 5) this.hist.shift();
    if (this.smoothOn && this.hist.length >= 5) this._smooth();
  }
  _smooth() {
    // cerca un singolo campione anomalo (picco) o un salto a gradino durante movimenti lenti
    const H = this.hist, p = H[1], m = H[2], n = H[3];
    const d = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2]);
    const thr = 0.12;
    if (d(m, p) > thr && d(m, n) > thr && d(p, n) < thr * 0.5) { this._anom(m, 'picco'); return; }
    const pre = d(H[0], H[1]), jump = d(m, n), post = d(n, H[4]);
    if (jump > 0.18 && pre < 0.03 && post < 0.03) this._anom(n, 'salto');
  }
  _anom(s, type) {
    const last = this.anoms[this.anoms.length - 1];
    if (last && s[0] - last.t < 60) return;
    this.anoms.push({ t: s[0], x: s[1], y: s[2], type });
  }
  circStats() {
    const v = [...this.circ].filter(r => r > 0.5);
    const cov = v.length / this.N;
    if (v.length < 8) return { cov, n: v.length };
    const rms = Math.sqrt(mean(v.map(r => (r - 1) ** 2)));
    const sorted = [...v].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
    const holes = [];
    for (let i = 0; i < this.N; i++) { const r = this.circ[i]; if (r > 0.5 && r < med * 0.86) holes.push(i * 360 / this.N); }
    const dirs = DIRS8.map(([deg, name, ar]) => { const i = Math.round(deg / 360 * this.N) % this.N; const r = Math.max(this.circ[i], this.circ[(i + 1) % this.N], this.circ[(i - 1 + this.N) % this.N]); return { deg, name, ar, r }; });
    return { cov, n: v.length, rms, min: sorted[0], max: sorted[sorted.length - 1], avg: mean(v), med, holes, dirs };
  }
}

/* Test a riposo: offset, rumore, deriva */
function restAnalyze(samples, lsb) {
  if (samples.length < 10) return null;
  const xs = samples.map(s => s[1]), ys = samples.map(s => s[2]);
  const mx = mean(xs), my = mean(ys), off = Math.hypot(mx, my);
  const p2p = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const sd = Math.max(std(xs), std(ys));
  const n = samples.length, k = Math.max(3, Math.floor(n / 5));
  const a = samples.slice(0, k), b = samples.slice(-k);
  const creep = Math.hypot(mean(b.map(s => s[1])) - mean(a.map(s => s[1])), mean(b.map(s => s[2])) - mean(a.map(s => s[2])));
  const tol = Math.max(lsb, 0.001);
  let v = 'ok';
  const why = [];
  if (off > 0.08) { v = 'fail'; why.push('centro molto spostato (drift)'); } else if (off > 0.035 + tol) { v = 'warn'; why.push('centro leggermente spostato'); }
  if (p2p > 0.1) { v = 'fail'; why.push('lettura instabile (rumore forte)'); } else if (p2p > 0.04 + 2 * tol && v === 'ok') { v = 'warn'; why.push('rumore sopra la norma'); }
  if (creep > 0.03 && v !== 'fail') { v = 'warn'; why.push('il valore si sposta da solo nel tempo'); }
  return { mx, my, off, p2p, sd, creep, v, why, n };
}

/* Rilevatore "spingi in una direzione e rilascia" (usato da test ritorno al centro e calibrazione) */
class PushRelease {
  constructor(sticks, onStep, dirs) { this.sticks = sticks; this.onStep = onStep; this.dirs = dirs || [0, 1, 2, 3, 4, 5, 6, 7]; this.reset(); }
  reset() { this.dir = 0; this.st = {}; for (const s of this.sticks) this.st[s] = { phase: 'push', buf: [] }; this.results = {}; for (const s of this.sticks) this.results[s] = []; this.done = false; }
  target() { return DIRS8[this.dirs[this.dir]]; }
  feed(f) {
    if (this.done) return;
    const [deg] = this.target();
    let allDone = true;
    for (const s of this.sticks) {
      const p = f[s], st = this.st[s]; if (!p) continue;
      const r = Math.hypot(p.x, p.y);
      if (st.phase === 'push') {
        if (r > 0.7 && angDiff(angDeg(p.x, p.y), deg) < 35) st.phase = 'release';
      } else if (st.phase === 'release') {
        if (r < 0.3) { st.buf.push([f.t, p.x, p.y]); while (st.buf.length && f.t - st.buf[0][0] > 350) st.buf.shift(); }
        else st.buf = [];
        if (st.buf.length > 4 && f.t - st.buf[0][0] > 300) {
          const xs = st.buf.map(b => b[1]), ys = st.buf.map(b => b[2]);
          if (Math.max(...xs) - Math.min(...xs) < 0.025 && Math.max(...ys) - Math.min(...ys) < 0.025) {
            this.results[s].push({ deg, x: mean(xs), y: mean(ys) }); st.phase = 'ok';
          }
        }
      }
      if (st.phase !== 'ok') allDone = false;
    }
    if (allDone) {
      this.dir++;
      for (const s of this.sticks) this.st[s] = { phase: 'push', buf: [] };
      const fin = this.dir >= this.dirs.length; if (fin) this.done = true;
      this.onStep && this.onStep(this.dir, fin);
    }
  }
  progress() { return this.sticks.map(s => this.st[s] ? this.st[s].phase : '-'); }
}
function snapAnalyze(pts) {
  if (!pts || pts.length < 3) return null;
  const cx = mean(pts.map(p => p.x)), cy = mean(pts.map(p => p.y));
  let spread = 0; for (const a of pts) for (const b of pts) spread = Math.max(spread, Math.hypot(a.x - b.x, a.y - b.y));
  const maxOff = Math.max(...pts.map(p => Math.hypot(p.x, p.y)));
  const v = spread > 0.09 ? 'fail' : spread > 0.045 ? 'warn' : 'ok'; // l'isteresi conta la dispersione; lo spostamento assoluto lo valuta il test a riposo
  return { cx, cy, spread, maxOff, v };
}

class TriggerTracker {
  constructor() { this.reset(); }
  reset() { this.hits = new Uint8Array(256); this.min = 255; this.max = 0; this.hist = []; this.presses = 0; this.armed = true; this.mismatch = 0; this.restAfter = []; this._relT = 0; this.seen = false; }
  add(v, dig, t) {
    v = clamp(v | 0, 0, 255); this.seen = true;
    this.hits[v] = 1; this.min = Math.min(this.min, v); this.max = Math.max(this.max, v);
    this.hist.push([t, v]); while (this.hist.length && t - this.hist[0][0] > 6000) this.hist.shift();
    if (this.armed && v > 200) { this.presses++; this.armed = false; this._restDone = false; }
    if (!this.armed && v < 30) { this.armed = true; }
    // valore di riposo: dopo un rilascio, quando la lettura resta ferma per 300 ms
    if (Math.abs(v - (this._sv ?? -99)) > 2) { this._sv = v; this._st = t; }
    else if (this.armed && v < 100 && !this._restDone && this.presses > 0 && t - this._st > 300) { this._restDone = true; this.restAfter.push(v); if (this.restAfter.length > 20) this.restAfter.shift(); }
    if (dig != null && ((v > 220 && !dig) || (v === 0 && dig))) this.mismatch++;
  }
  stats() {
    let c = 0; for (let i = this.min; i <= this.max; i++) c += this.hits[i];
    const span = this.max - this.min + 1, cov = span > 1 ? c / span : 0;
    const rest = this.restAfter.length ? Math.max(...this.restAfter) : this.min;
    let v = 'none', why = [];
    if (this.presses >= 2) {
      v = 'ok';
      if (this.max < 240) { v = 'fail'; why.push('non arriva a fine corsa (max ' + this.max + ')'); }
      else if (this.max < 252) { v = 'warn'; why.push('fine corsa un po’ corta'); }
      if (rest > 12) { v = 'fail'; why.push('non torna a zero (' + rest + ')'); } else if (rest > 4 && v === 'ok') { v = 'warn'; why.push('ritorno a zero incompleto (' + rest + ')'); }
      if (cov < 0.3) { v = v === 'ok' ? 'warn' : v; why.push('molti valori saltati: premi più lentamente o sensore sporco'); }
      if (this.mismatch > 3) { v = v === 'ok' ? 'warn' : v; why.push('lettura digitale incoerente con quella analogica'); }
    }
    return { min: this.min, max: this.max, cov, rest, presses: this.presses, mismatch: this.mismatch, v, why };
  }
}

class ButtonTracker {
  constructor() { this.reset(); this.thr = 25; this.ignore = new Set(); }
  reset() { this.s = {}; }
  feed(btn, t) {
    for (const [id, down] of Object.entries(btn)) {
      let b = this.s[id]; if (!b) b = this.s[id] = { down: false, presses: 0, chatter: 0, minPress: Infinity, tDown: 0, tUp: -1e9 };
      if (down && !b.down) { b.down = true; if (!this.ignore.has(id) && t - b.tUp < this.thr && b.presses > 0) b.chatter++; b.tDown = t; b.presses++; }
      else if (!down && b.down) { b.down = false; const d = t - b.tDown; if (!this.ignore.has(id)) b.minPress = Math.min(b.minPress, d); b.tUp = t; }
    }
  }
}

class ImuTracker {
  constructor() { this.reset(); }
  reset() { this.hist = []; this.gMax = [0, 0, 0]; this.aMax = [0, 0, 0]; this.aMin = [0, 0, 0]; }
  add(imu, t) {
    if (!imu) return;
    this.hist.push([t, ...imu.g, ...imu.a]); while (this.hist.length && t - this.hist[0][0] > 5000) this.hist.shift();
    for (let i = 0; i < 3; i++) { this.gMax[i] = Math.max(this.gMax[i], Math.abs(imu.g[i])); this.aMax[i] = Math.max(this.aMax[i], imu.a[i]); this.aMin[i] = Math.min(this.aMin[i], imu.a[i]); }
  }
}
function imuRestAnalyze(s) {
  if (s.length < 20) return null;
  const col = i => s.map(r => r[i]);
  const bias = [1, 2, 3].map(i => mean(col(i))), noise = [1, 2, 3].map(i => std(col(i)));
  const mag = s.map(r => Math.hypot(r[4], r[5], r[6])), g = mean(mag);
  const dead = [1, 2, 3, 4, 5, 6].some(i => std(col(i)) === 0 && Math.abs(mean(col(i))) < 1e-9);
  let v = 'ok'; const why = [];
  const mb = Math.max(...bias.map(Math.abs)), mn = Math.max(...noise);
  if (dead) { v = 'warn'; why.push('un asse legge sempre 0: muovi il controller per verificare che risponda'); }
  if (mb > 15) { v = 'fail'; why.push('giroscopio deriva molto a riposo'); } else if (mb > 4) { v = v === 'ok' ? 'warn' : v; why.push('deriva del giroscopio sopra la norma'); }
  if (mn > 3) { v = v === 'ok' ? 'warn' : v; why.push('giroscopio rumoroso (controller fermo?)'); }
  if (Math.abs(g - 1) > 0.2) { v = 'fail'; why.push('accelerometro non misura 1 g'); } else if (Math.abs(g - 1) > 0.08) { v = v === 'ok' ? 'warn' : v; why.push('accelerometro un po’ fuori scala'); }
  return { bias, noise, g, v, why };
}

class LinkMonitor {
  constructor() { this.reset(); }
  reset() { this.ts = []; this.hzHist = []; this.lastSec = 0; this.cab = null; }
  add(t) {
    const prev = this.ts[this.ts.length - 1];
    this.ts.push(t); while (this.ts.length && t - this.ts[0] > 3000) this.ts.shift();
    if (this.cab && prev) {
      const g = t - prev; this.cab.n++;
      if (g > 40) this.cab.gaps.push(g);
      this.cab.maxGap = Math.max(this.cab.maxGap, g);
    }
    if (t - this.lastSec > 500) { this.lastSec = t; this.hzHist.push(this.rate()); if (this.hzHist.length > 120) this.hzHist.shift(); }
  }
  rate() { const n = this.ts.length; if (n < 3) return 0; const span = this.ts[n - 1] - this.ts[0]; return span > 0 ? (n - 1) / span * 1000 : 0; }
  intervals() { const iv = []; for (let i = 1; i < this.ts.length; i++) iv.push(this.ts[i] - this.ts[i - 1]); return iv; }
}

/* Registro dei risultati (report) */
const Results = {
  map: new Map(),
  set(id, area, name, v, value = '', detail = '') {
    this.map.set(id, { id, area, name, v, value, detail, t: new Date() });
    if (window.App) App.onResults();
  },
  clear() { this.map.clear(); if (window.App) App.onResults(); },
  list() { return [...this.map.values()]; },
  areaVerdict(area) {
    const l = this.list().filter(r => r.area === area); if (!l.length) return null;
    return l.some(r => r.v === 'fail') ? 'fail' : l.some(r => r.v === 'warn') ? 'warn' : l.every(r => r.v === 'info') ? 'info' : 'ok';
  }
};

/* ---------- circolarità obiettivo ----------
   Le uscite dei controller sono limitate a ±1 per asse: se il bordo dello stick "sfora" il 100%,
   i punti cardinali restano a 1 e le diagonali salgono oltre 1 (forma più quadrata, come i Sony di fabbrica).
   Da un profilo misurato (raggio massimo per settore) si prevede l'errore medio per ogni fattore di scala. */
function rmsFromSectors(circ) { const v = [...circ].filter(r => r > 0.5); return v.length < 8 ? null : Math.sqrt(mean(v.map(r => (r - 1) ** 2))); }
function predictSectors(circ, rho) {
  const N = circ.length, out = new Float32Array(N);
  for (let i = 0; i < N; i++) { const r = circ[i]; if (r <= 0.5) continue; const a = i / N * 2 * Math.PI; out[i] = Math.hypot(clamp(r * Math.cos(a) / rho, -1, 1), clamp(r * Math.sin(a) / rho, -1, 1)); }
  return out;
}
function rhoForTarget(circ, target) {
  const cand = [];
  for (let rho = 1.12; rho >= 0.6; rho -= 0.0025) { const e = rmsFromSectors(predictSectors(circ, rho)); if (e != null) cand.push([rho, e]); }
  if (!cand.length) return null;
  let mi = 0; cand.forEach((c, i) => { if (c[1] < cand[mi][1]) mi = i; });
  let best = cand[mi]; for (const c of cand.slice(mi)) if (Math.abs(c[1] - target) < Math.abs(best[1] - target)) best = c;
  return { rho: best[0], pred: best[1], min: cand[mi][1] };
}
function circFromPoints(pts, N = 90) {
  const c = new Float32Array(N);
  for (const [x, y] of pts) { const r = Math.hypot(x, y); if (r <= 0.25) continue; const i = ((Math.round(Math.atan2(y, x) / (2 * Math.PI) * N)) % N + N) % N; if (r > c[i]) c[i] = r; }
  return c;
}

/* ---------- snapback: dinamica del ritorno al centro dopo il rilascio dal bordo ---------- */
function snapbackAnalyze(buf) { // buf: [t ms dal rilascio, proiezione sulla direzione spinta]
  if (buf.length < 8) return null;
  const tail = buf.filter(b => b[0] > buf[buf.length - 1][0] - 80), fin = mean(tail.map(b => b[1]));
  let tReturn = null, over = 0, osc = 0, sign = 1, settle = 0;
  for (const [t, p] of buf) {
    if (tReturn == null && p < 0.15) tReturn = t;
    if (-p > over) over = -p;
    if (Math.abs(p) > 0.04) { const sg = Math.sign(p); if (sg !== sign) { osc++; sign = sg; } }
    if (Math.abs(p - fin) > 0.04) settle = t;
  }
  return { tReturn, over, osc, settle };
}
function snapbackVerdict(list) {
  const ok = list.filter(Boolean); if (!ok.length) return null;
  const ret = ok.map(r => r.tReturn == null ? 999 : r.tReturn), maxRet = Math.max(...ret), meanRet = mean(ret);
  const maxOver = Math.max(...ok.map(r => r.over)), maxOsc = Math.max(...ok.map(r => r.osc)), maxSettle = Math.max(...ok.map(r => r.settle));
  let v = 'ok'; const why = [];
  if (maxRet > 90) { v = 'fail'; why.push('ritorno lento (' + maxRet.toFixed(0) + ' ms)'); } else if (maxRet > 50) { v = 'warn'; why.push('ritorno un po’ lento'); }
  if (maxOver > 0.25) { v = 'fail'; why.push('rimbalzo forte oltre il centro (' + pct(maxOver, 0) + ')'); } else if (maxOver > 0.12) { v = v === 'ok' ? 'warn' : v; why.push('rimbalzo oltre il centro (' + pct(maxOver, 0) + ')'); }
  if (maxOsc >= 2 && v === 'ok') { v = 'warn'; why.push('oscilla prima di fermarsi'); }
  return { v, why, meanRet, maxRet, maxOver, maxOsc, maxSettle };
}

/* ---------- tipo di sensore (stima): potenziometro o magnetico (Hall/TMR) ---------- */
function sensorGuess(tr, rest, lsb) {
  if (!rest || tr.moving < 200) return { kind: null, why: 'servono il test a riposo e qualche movimento lento' };
  const sdL = rest.sd / lsb, ratio = tr.reversals / (tr.moving * 11);
  const d = { sdL, ratio };
  if (sdL < 0.25 && ratio < 0.01) return Object.assign(d, { kind: 'mag', why: 'lettura ferma a riposo e senza micro-inversioni in movimento' });
  if (sdL > 0.4 || ratio > 0.04) return Object.assign(d, { kind: 'pot', why: 'rumore e micro-inversioni tipici delle piste resistive' });
  return Object.assign(d, { kind: null, why: 'segnali non abbastanza chiari' });
}
const SENSOR_NAMES = { pot: 'potenziometro (classico)', mag: 'magnetico (Hall/TMR)' };

/* ---------- zona morta come la applicano i giochi ---------- */
function applyDeadzone(x, y, o) {
  const span = Math.max(0.02, 1 - o.outer - o.inner);
  const map = a => { if (a <= o.inner) return 0; const r = Math.min(1, (a - o.inner) / span); return Math.min(1, o.anti + (1 - o.anti) * r); };
  if (o.shape === 'axial') return [Math.sign(x) * map(Math.abs(x)), Math.sign(y) * map(Math.abs(y))];
  const r = Math.hypot(x, y); if (r <= o.inner) return [0, 0];
  const nr = map(r); return [x / r * nr, y / r * nr];
}
