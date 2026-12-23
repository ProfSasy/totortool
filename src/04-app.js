/* ============================ APP ============================ */
const App = {
  drv: null, cur: null, panel: 'home',
  tr: { L: new StickTracker(), R: new StickTracker() },
  trig: { L: new TriggerTracker(), R: new TriggerTracker() },
  btn: new ButtonTracker(), imu: new ImuTracker(), link: new LinkMonitor(),
  listeners: new Set(), zoom: { L: 1, R: 1 }, rest: { L: null, R: null }, snap: { L: null, R: null },
  touch: { grid: null, multi: false, clicks: 0 }, btnEls: { home: {}, main: {} },

  init() {
    Theme.load(); Theme.initUI();
    $$('#nav button').forEach(b => b.onclick = () => this.show(b.dataset.p));
    $('#btnHid').onclick = () => this.connectHID();
    $('#btnDisc').onclick = () => this.detach('Disconnesso.');
    $('#gpSelect').onchange = e => { const v = e.target.value; e.target.value = ''; if (v !== '') this.attach(new GamepadDriver(+v)); };
    window.addEventListener('gamepadconnected', () => this.refreshGamepads());
    window.addEventListener('gamepaddisconnected', () => this.refreshGamepads());
    setInterval(() => this.refreshGamepads(), 2000);
    if (navigator.hid) navigator.hid.addEventListener('disconnect', e => { if (this.drv && this.drv.dev === e.device) this.lost(); });
    $$('.seg[data-zoom]').forEach(s => s.onclick = e => { const b = e.target.closest('button'); if (!b) return; $$('button', s).forEach(x => x.classList.toggle('act', x === b)); this.zoom[s.dataset.zoom] = +b.dataset.z; });
    $('#btnReset').onclick = () => { this.btn.reset(); this.renderBtnTable(); };
    $('#chatterStrict').onchange = e => this.btn.thr = e.target.checked ? 40 : 25;
    $('#stClear').onclick = () => { this.tr.L.clearCirc(); this.tr.R.clearCirc(); };
    $$('[data-stest]').forEach(b => b.onclick = () => Sticks.run(b.dataset.stest));
    $$('[data-treset]').forEach(b => b.onclick = () => this.trig[b.dataset.treset].reset());
    $('#imuRest').onclick = () => Tests.imuRest();
    $('#touchReset').onclick = () => this.resetTouch();
    $('#cabStart').onclick = () => Tests.cable();
    $('#btnWizard').onclick = () => Wizard.start();
    Tests.initRumble(); Tests.initAudio(); Report.init(); Pad.init();
    this.refreshGamepads();
    requestAnimationFrame(() => this.loop());
    if (!navigator.hid) $('#btnHid').title = 'WebHID non disponibile in questo browser: vedi Aiuto';
  },

  show(p) {
    this.panel = p; if (typeof Diag !== 'undefined') Diag.ui('pagina: ' + p);
    $$('#nav button').forEach(b => b.classList.toggle('act', b.dataset.p === p));
    $$('.panel').forEach(s => s.classList.toggle('act', s.id === 'p-' + p));
    if (p === 'calib') Calib.render();
    if (p === 'report') Report.render();
    window.scrollTo({ top: 0 });
  },

  refreshGamepads() {
    const sel = $('#gpSelect'), gps = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
    const sig = gps.map(g => g.index + g.id).join('|'); if (sig === this._gpSig) return; this._gpSig = sig;
    sel.innerHTML = '';
    sel.append(h('option', { value: '' }, gps.length ? `Altri controller (${gps.length} rilevati)…` : 'Altri controller: premi un tasto sul pad…'));
    gps.forEach(g => sel.append(h('option', { value: g.index }, `${g.index}: ${g.id.slice(0, 70)}`)));
  },

  async connectHID() {
    if (!navigator.hid) { toast('Il browser non supporta <b>WebHID</b>. Usa Chrome o Edge aggiornati. Se hai aperto il file dal disco e non funziona, vedi la pagina <b>Aiuto</b>.', 'fail', 8000); this.show('help'); return; }
    let devs;
    try { devs = await navigator.hid.requestDevice({ filters: HID_FILTERS }); } catch (e) { toast('Richiesta annullata: ' + esc(e.message), 'warn'); return; }
    if (!devs || !devs.length) return;
    const dev = devs[0];
    let drv;
    try { drv = makeHidDriver(dev); } catch (e) { toast(esc(e.message), 'fail'); return; }
    $('#connTxt').textContent = 'Connessione…';
    try { await drv.init(); }
    catch (e) {
      console.error(e); try { await drv.close(); } catch (_) { }
      toast('Connessione fallita: ' + esc(e.message) + (/open|access|denied|permission/i.test(e.message) ? '<br>Chiudi Steam/DS4Windows/altri programmi che usano il controller. Su Linux servono le regole udev (vedi Aiuto).' : ''), 'fail', 9000);
      $('#connTxt').textContent = 'Nessun controller'; return;
    }
    this.attach(drv, true);
    if (drv.genuine === false) toast('⚠ Il controller sembra <b>non originale</b>: calibrazione disattivata per sicurezza. I test funzionano comunque.', 'warn', 8000);
  },

  async attach(drv, already = false) {
    if (this.drv) { const old = this.drv; this.drv = null; try { await old.close(); } catch (e) { } }
    if (!already) { try { await drv.init(); } catch (e) { toast('Errore: ' + esc(e.message), 'fail'); return; } }
    this.drv = drv; this.cur = null;
    drv.onFrame = f => this.onFrame(f);
    drv.onLost = () => this.lost();
    for (const s of ['L', 'R']) { this.tr[s].reset(); this.trig[s].reset(); this.rest[s] = null; this.snap[s] = null; }
    this.btn.reset(); this.imu.reset(); this.link.reset(); this.resetTouch();
    this.btn.ignore = new Set(drv.family === 'sony' && drv.hid ? ['l2', 'r2'] : drv.model === 'GP' ? ['b6', 'b7'] : []);
    Results.clear();
    $('#connChip').classList.add('on'); $('#connTxt').textContent = drv.name;
    $('#btnDisc').disabled = false;
    $('#homeEmpty').style.display = 'none'; $('#homeLive').style.display = '';
    this.btnEls.home = this.buildButtons($('#hBtns'), drv.buttonDefs);
    this.btnEls.main = this.buildButtons($('#bBtns'), drv.buttonDefs);
    this.renderBtnTable();
    const c = drv.caps;
    const vis = { imu: c.imu, touch: c.touch, triggers: c.trig, rumble: true };
    $$('#nav button').forEach(b => { if (b.dataset.p in vis) b.classList.toggle('hide', !vis[b.dataset.p]); });
    $('#cardR').style.display = c.stick2 ? '' : 'none';
    $('#hR').closest('.card').style.display = c.stick2 ? '' : 'none';
    Tests.onAttach(drv); Pad.onAttach(drv);
    try { await Calib.checkOnConnect(drv); } catch (e) { console.warn('ultima calibrazione', e); }
    this.renderDevice();
    if (this.panel === 'calib') Calib.render();
    toast('Collegato: <b>' + esc(drv.name) + '</b> (' + esc(drv.conn) + ')', 'ok');
    if (drv.hid && drv.conn === 'Bluetooth' && (c.sonyCalib || c.finetune)) toast('Collegato via Bluetooth: i test funzionano, ma per la <b>calibrazione</b> serve il cavo USB.', 'info', 7000);
  },

  async detach(msg) {
    Wizard.stop();
    if (this.drv) { const d = this.drv; this.drv = null; try { await d.close(); } catch (e) { } }
    this.cur = null;
    $('#connChip').classList.remove('on'); $('#connTxt').textContent = 'Nessun controller'; $('#btnDisc').disabled = true;
    $('#homeEmpty').style.display = ''; $('#homeLive').style.display = 'none';
    this.renderDevice(); if (this.panel === 'calib') Calib.render(); Pad.onDetach();
    if (msg) toast(msg, 'info');
  },
  lost() {
    if (!this.drv) return;
    if (this.link.cab) this.link.cab.lost++;
    if (Calib.busy) { toast('Controller scollegato durante la calibrazione. Ricollegalo e ricontrolla con i test.', 'fail', 9000); }
    this.detach('Controller scollegato.');
    Calib.cancelWaits(); // altrimenti una procedura aperta aspetterebbe per sempre
  },

  onFrame(f) {
    const prev = this.cur; this.cur = f;
    this.link.add(f.t);
    this.btn.feed(f.btn, f.t);
    this.tr.L.add(f.L, f.t); if (f.R) this.tr.R.add(f.R, f.t);
    if (f.trig && !f.trig.digital) {
      const dl = this.drv.family === 'sony' && this.drv.hid ? f.btn.l2 : null, dr = this.drv.family === 'sony' && this.drv.hid ? f.btn.r2 : null;
      this.trig.L.add(f.trig.rl, dl, f.t); this.trig.R.add(f.trig.rr, dr, f.t);
    }
    this.imu.add(f.imu, f.t);
    if (f.touch) this.feedTouch(f);
    for (const fn of this.listeners) { try { fn(f, prev); } catch (e) { console.warn(e); } }
  },

  /* ---------- rendering ---------- */
  buildButtons(cont, defs) {
    cont.innerHTML = ''; const map = {};
    for (const d of defs) { const e = h('div', { class: 'bt' }, d.label, d.small ? h('small', {}, d.small) : null); cont.append(e); map[d.id] = e; }
    return map;
  },
  updButtons(map) {
    const f = this.cur; if (!f) return;
    for (const [id, e] of Object.entries(map)) {
      const s = this.btn.s[id]; const down = !!f.btn[id];
      e.classList.toggle('down', down);
      e.classList.toggle('done', !!(s && s.presses > 0 && !down));
      e.classList.toggle('chat', !!(s && (s.chatter > 0 || s.minPress < 12)));
    }
  },
  renderBtnTable() {
    const tb = $('#btnTable tbody'); if (!tb) return; tb.innerHTML = '';
    const defs = this.drv ? this.drv.buttonDefs : [];
    let done = 0;
    for (const d of defs) {
      const s = this.btn.s[d.id] || { presses: 0, chatter: 0, minPress: Infinity };
      if (s.presses > 0) done++;
      const bad = s.chatter > 0 || s.minPress < 12;
      tb.append(h('tr', {}, h('td', {}, d.label), h('td', { class: 'mono' }, s.presses), h('td', { class: 'mono ' + (s.chatter ? 'fail' : '') }, s.chatter),
        h('td', { class: 'mono ' + (bad ? 'fail' : '') }, isFinite(s.minPress) ? s.minPress.toFixed(0) + ' ms' : (this.btn.ignore.has(d.id) ? 'analogico' : '—'))));
    }
    const tot = defs.length;
    setVerdict('#btnProg', done === tot && tot ? 'ok' : 'none', `${done} di ${tot} premuti`);
    this.commitButtons(false);
  },
  commitButtons(final) {
    if (!this.drv) return;
    const defs = this.drv.buttonDefs, miss = [], bad = [];
    for (const d of defs) { const s = this.btn.s[d.id]; if (!s || !s.presses) miss.push(d.label); else if (s.chatter > 0 || s.minPress < 12) bad.push(d.label); }
    if (!final && miss.length) return;
    if (!final && !miss.length && this._btnCommitted === bad.join()) return;
    this._btnCommitted = bad.join();
    const v = bad.length ? (bad.length > 2 ? 'fail' : 'warn') : miss.length ? 'warn' : 'ok';
    Results.set('buttons', 'Pulsanti', 'Tutti i pulsanti', v, `${defs.length - miss.length}/${defs.length}`, [bad.length ? 'Rimbalzi/contatto instabile: ' + bad.join(', ') : '', miss.length ? 'Non provati: ' + miss.join(', ') : ''].filter(Boolean).join('. ') || 'Nessun rimbalzo rilevato');
  },
  renderDevice() {
    const d = this.drv;
    $('#devName').textContent = d ? d.name : 'Nessun controller';
    $('#devSub').textContent = d ? (d.hid ? 'Accesso completo (WebHID)' : 'Modalità base (Gamepad API)') : 'Collega il controller e premi “Connetti”.';
    const kv = $('#devKv'); kv.innerHTML = '';
    if (!d) return;
    for (const [k, v] of d.info) {
      const cls = /CLONE|SBLOCCATA/.test(v) ? 'fail' : /originale|verificata/.test(v) ? 'ok' : k === 'Ultima calibrazione' && /poi modificata|sconosciuta/.test(v) ? 'warn' : '';
      kv.append(h('dt', {}, k), h('dd', { class: cls, title: v }, v));
    }
    kv.append(h('dt', {}, 'Batteria'), h('dd', { id: 'kvBat' }, '—'), h('dt', {}, 'Frequenza'), h('dd', { id: 'kvHz' }, '—'));
  },

  loop() {
    requestAnimationFrame(() => this.loop());
    const f = this.cur, d = this.drv;
    if (!d || !f) return;
    const t = now();
    if (!this._slow || t - this._slow > 250) {
      this._slow = t;
      const hz = this.link.rate();
      const hzTxt = d.model === 'GP' ? (hz ? '~' + hz.toFixed(0) + ' (*)' : '—') : hz.toFixed(0) + ' Hz';
      const bst = f.bat ? (f.bat.err ? 'errore' : f.bat.full ? 'carica completa' : f.bat.charging ? 'in carica' : '') : '';
      const bt = f.bat ? `${f.bat.level}%${bst ? ' · ' + bst : ''}` : 'n/d';
      if ($('#kvBat')) $('#kvBat').textContent = bt; if ($('#kvHz')) $('#kvHz').textContent = hzTxt;
      $('#hBat').innerHTML = f.bat ? lcdVal(f.bat.level + '%') : lcdVal('n/d'); $('#hBatS').textContent = f.bat ? (bst || 'a batteria') : 'non disponibile'; $('#hHz').innerHTML = lcdVal(d.model === 'GP' ? (hz ? hz.toFixed(0) : '—') : hz.toFixed(0)) + '<span class="u">Hz</span>';
      if (this.panel === 'buttons') this.renderBtnTable(); else this.commitButtons(false);
      if (this.panel === 'home' && f.imu) statBoxes($('#hImu'), [['gyro X °/s', f.imu.g[0].toFixed(1)], ['gyro Y °/s', f.imu.g[1].toFixed(1)], ['gyro Z °/s', f.imu.g[2].toFixed(1)], ['acc X g', f.imu.a[0].toFixed(2)], ['acc Y g', f.imu.a[1].toFixed(2)], ['acc Z g', f.imu.a[2].toFixed(2)]]);
      this.updNavStatus();
    }
    const P = this.panel;
    if (P === 'home') {
      this.drawStick($('#hL'), this.tr.L, f.L, 1, {}); $('#hLtxt').textContent = this.axTxt(f.L);
      if (f.R) { this.drawStick($('#hR'), this.tr.R, f.R, 1, {}); $('#hRtxt').textContent = this.axTxt(f.R); }
      const tl = f.trig ? f.trig.L : 0, trr = f.trig ? f.trig.R : 0;
      $('#hTL').style.height = (tl * 100) + '%'; $('#hTR').style.height = (trr * 100) + '%';
      if (f.trig) { $('#hTLv').innerHTML = lcdVal(f.trig.rl); $('#hTRv').innerHTML = lcdVal(f.trig.rr); }
      this.updButtons(this.btnEls.home);
    } else if (P === 'buttons') this.updButtons(this.btnEls.main);
    else if (P === 'sticks') Sticks.draw();
    else if (P === 'triggers') Tests.drawTriggers();
    else if (P === 'imu') Tests.drawImu();
    else if (P === 'touch') this.drawTouch();
    else if (P === 'link') Tests.drawLink();
    else if (P === 'calib') Calib.draw();
    Tests.micTick();
  },
  axTxt(p) { return p ? `${f3(p.x)} ${f3(p.y)}` + (this.drv.rawMax > 1 ? `  [${p.rx},${p.ry}]` : '') : ''; },
  updNavStatus() {
    const m = { buttons: 'Pulsanti', sticks: ['Analogico sx', 'Analogico dx'], triggers: 'Grilletti', rumble: 'Vibrazione', imu: 'Giroscopio', touch: 'Touchpad', lights: 'Luci e audio', link: 'Connessione' };
    for (const [k, a] of Object.entries(m)) {
      const vs = [].concat(a).map(x => Results.areaVerdict(x)).filter(Boolean);
      const v = vs.includes('fail') ? 'fail' : vs.includes('warn') ? 'warn' : vs.length ? 'ok' : null;
      const el = $('#st-' + k); if (el) { el.textContent = v ? { ok: '●', warn: '●', fail: '●' }[v] : ''; el.className = 'st ' + (v || ''); }
    }
  },

  drawStick(cv, tr, p, zoom = 1, o = {}) {
    const ctx = cv.getContext('2d'), W = cv.width, c = W / 2, R = W / 2 - 16;
    const map = (x, y) => { let X = x * zoom, Y = y * zoom; return [c + X * R, c + Y * R]; };
    ctx.clearRect(0, 0, W, W);
    ctx.fillStyle = PAL.screen; ctx.beginPath(); ctx.arc(c, c, R + 10, 0, 7); ctx.fill();
    ctx.strokeStyle = PAL.grid; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(c - R - 8, c); ctx.lineTo(c + R + 8, c); ctx.moveTo(c, c - R - 8); ctx.lineTo(c, c + R + 8); ctx.stroke();
    for (const k of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.arc(c, c, R * k, 0, 7); ctx.stroke(); }
    ctx.strokeStyle = PAL.ring; ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    if (zoom === 1) {
      ctx.strokeStyle = PAL.grid2; ctx.strokeRect(c - R, c - R, 2 * R, 2 * R);
      // circolarità
      const N = tr.N, pts = [];
      for (let i = 0; i < N; i++) { const r = tr.circ[i]; if (r > 0.5) { const a = i / N * 2 * Math.PI; pts.push([i, r, c + Math.cos(a) * r * R, c + Math.sin(a) * r * R]); } }
      if (pts.length > 2) {
        ctx.fillStyle = `rgba(${PAL.accRgb},.06)`; ctx.beginPath(); pts.forEach((q, k) => k ? ctx.lineTo(q[2], q[3]) : ctx.moveTo(q[2], q[3])); ctx.closePath(); ctx.fill();
        ctx.lineWidth = 3;
        for (let k = 0; k < pts.length; k++) {
          const a = pts[k], b = pts[(k + 1) % pts.length]; if ((b[0] - a[0] + N) % N > 3) continue;
          const dev = Math.abs((a[1] + b[1]) / 2 - 1);
          ctx.strokeStyle = dev < 0.05 ? PAL.ok : dev < 0.12 ? PAL.warn : PAL.fail;
          ctx.beginPath(); ctx.moveTo(a[2], a[3]); ctx.lineTo(b[2], b[3]); ctx.stroke();
        }
        ctx.lineWidth = 1;
      }
      for (const an of tr.anoms) { const [x, y] = map(an.x, an.y); ctx.strokeStyle = PAL.anom; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke(); ctx.lineWidth = 1; }
    } else {
      ctx.fillStyle = PAL.dim; ctx.font = '11px ' + FONT;
      ctx.fillText('zoom ' + zoom + 'x  (bordo = ±' + (1 / zoom).toFixed(2) + ')', 8, W - 8);
    }
    if (o.rest) for (const q of o.rest) { const [x, y] = map(q.x, q.y); ctx.fillStyle = PAL.blue; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.fill(); }
    if (o.target != null) {
      const a = o.target * Math.PI / 180; ctx.strokeStyle = PAL.acc; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R); ctx.stroke(); ctx.lineWidth = 1;
    }
    // scia
    const tl = tr.trail;
    for (let i = 1; i < tl.length; i++) { const [x1, y1] = map(tl[i - 1][0], tl[i - 1][1]), [x2, y2] = map(tl[i][0], tl[i][1]); ctx.strokeStyle = `rgba(${PAL.accRgb},${i / tl.length * 0.75})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
    if (p) {
      let [x, y] = map(p.x, p.y); const out = Math.abs(p.x * zoom) > 1.15 || Math.abs(p.y * zoom) > 1.15;
      x = clamp(x, 4, W - 4); y = clamp(y, 4, W - 4);
      ctx.fillStyle = out ? PAL.warn : '#F6F3FF'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
      ctx.strokeStyle = PAL.acc; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1;
    }
  },

  /* ---------- touchpad ---------- */
  resetTouch() { this.touch = { grid: new Uint8Array(16 * 8), multi: false, clicks: 0, trail: [] }; },
  feedTouch(f) {
    const [TW, TH] = this.drv.touchSize || [1920, 1080], T = this.touch;
    const act = f.touch.filter(p => p.active);
    if (act.length >= 2) T.multi = true;
    for (const p of act) { const gx = clamp(Math.floor(p.x / TW * 16), 0, 15), gy = clamp(Math.floor(p.y / TH * 8), 0, 7); T.grid[gy * 16 + gx] = 1; T.trail.push([p.x / TW, p.y / TH, p.id]); if (T.trail.length > 400) T.trail.shift(); }
    if (f.btn.tpad && !this._tpadPrev) T.clicks++; this._tpadPrev = f.btn.tpad;
  },
  drawTouch() {
    const cv = $('#touchC'), ctx = cv.getContext('2d'), W = cv.width, H = cv.height, T = this.touch, f = this.cur;
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = PAL.screen; ctx.fillRect(0, 0, W, H);
    const cw = W / 16, ch = H / 8;
    for (let i = 0; i < 128; i++) { const x = (i % 16) * cw, y = Math.floor(i / 16) * ch; ctx.fillStyle = T.grid[i] ? 'rgba(69,209,125,.32)' : PAL.cell; ctx.fillRect(x + 1, y + 1, cw - 2, ch - 2); }
    ctx.strokeStyle = `rgba(${PAL.accRgb},.35)`; ctx.lineWidth = 2; ctx.beginPath(); let prev = null;
    for (const [x, y, id] of T.trail) { if (prev && prev[2] === id && Math.hypot(prev[0] - x, prev[1] - y) < 0.08) ctx.lineTo(x * W, y * H); else ctx.moveTo(x * W, y * H); prev = [x, y, id]; } ctx.stroke();
    if (f && f.touch) {
      const [TW, TH] = this.drv.touchSize;
      f.touch.forEach((p, i) => { if (!p.active) return; ctx.fillStyle = i ? PAL.teal : PAL.acc; ctx.beginPath(); ctx.arc(p.x / TW * W, p.y / TH * H, 16, 0, 7); ctx.fill(); ctx.fillStyle = '#000'; ctx.font = 'bold 14px ' + FONT; ctx.fillText(i + 1, p.x / TW * W - 4, p.y / TH * H + 5); });
      if (f.btn.tpad) { ctx.strokeStyle = PAL.warn; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6); }
    }
    const cov = T.grid.reduce((s, v) => s + v, 0) / 128;
    statBoxes($('#touchStats'), [['Superficie coperta', pct(cov, 0), cov > 0.9 ? 'ok' : ''], ['Multitouch (2 dita)', T.multi ? 'sì' : 'non ancora', T.multi ? 'ok' : ''], ['Click touchpad', T.clicks, T.clicks ? 'ok' : ''], ['Celle vuote', 128 - T.grid.reduce((s, v) => s + v, 0)]]);
    if (!this._tch || now() - this._tch > 700) {
      this._tch = now();
      if (cov > 0.15) {
        const v = cov >= 0.9 && T.multi && T.clicks ? 'ok' : cov >= 0.9 ? 'warn' : cov >= 0.6 ? 'warn' : 'fail';
        if (cov >= 0.6 || T.clicks) { Results.set('touch', 'Touchpad', 'Superficie, multitouch, click', v, pct(cov, 0), `${T.multi ? 'Multitouch OK' : 'Multitouch non provato'}, click ${T.clicks ? 'OK' : 'non provato'}${cov < 0.9 ? ', zone non lette o non ancora toccate' : ''}`); setVerdict('#vTouch', v); }
      }
    }
  },
  onResults() { if (this.panel === 'report') Report.render(); this.updNavStatus && this.updNavStatus(); }
};

/* ============================ ANALOGICI ============================ */
const Sticks = {
  test: null,
  sides() { return App.drv && App.drv.caps.stick2 ? ['L', 'R'] : ['L']; },
  lsb() { const d = App.drv; return !d ? 0.01 : d.rawMax === 255 ? 2 / 255 : d.rawMax === 4095 ? 1 / 1400 : 1 / 32767; },
  name(s) { return s === 'L' ? 'Analogico sx' : 'Analogico dx'; },
  box(html) { $('#stestBox').innerHTML = html; },
  stop() { if (this.test && this.test.off) this.test.off(); this.test = null; App.tr.L.smoothOn = App.tr.R.smoothOn = false; },
  run(kind) {
    if (!App.drv) { toast('Collega prima un controller.', 'warn'); return; }
    this.stop();
    this[kind]();
  },
  listen(fn) { App.listeners.add(fn); return () => App.listeners.delete(fn); },

  rest(onDone) {
    const sides = this.sides(), S = { L: [], R: [] }, dur = 5000; let t0 = null;
    this.box(`<div class="big-instr">Non toccare gli analogici</div><div class="sp"></div><div class="prog"><i id="stP"></i></div>`);
    const off = this.listen(f => {
      if (t0 == null) t0 = f.t;
      for (const s of sides) if (f[s]) S[s].push([f.t, f[s].x, f[s].y]);
      const k = (f.t - t0) / dur; const p = $('#stP'); if (p) p.style.width = pct(Math.min(1, k));
      if (k >= 1) { off(); this.test = null; finish(); }
    });
    this.test = { kind: 'rest', off };
    const finish = () => {
      let html = '<div class="grid g2">';
      for (const s of sides) {
        const r = restAnalyze(S[s], this.lsb()); App.rest[s] = r; if (!r) continue;
        Results.set('st' + s + 'rest', this.name(s), 'Drift a riposo', r.v, 'offset ' + pct(r.off), (r.why.join('; ') || 'centro stabile') + ` · rumore p-p ${pct(r.p2p)} · deriva ${pct(r.creep)}`);
        html += `<div class="card"><div class="hd"><h4>${this.name(s)}</h4>${verdictEl(r.v)}</div><div class="stats">
          <div class="stat"><b>${f3(r.mx)}</b><span>centro X</span></div><div class="stat"><b>${f3(r.my)}</b><span>centro Y</span></div>
          <div class="stat"><b>${pct(r.off)}</b><span>spostamento</span></div><div class="stat"><b>${pct(r.p2p)}</b><span>rumore picco-picco</span></div>
          <div class="stat"><b>${pct(r.creep)}</b><span>deriva in 5 s</span></div></div>
          <p class="muted">${r.why.length ? esc(r.why.join('. ')) + '.' : 'Centro stabile e preciso.'} ${r.v !== 'ok' && r.off > 0.035 ? 'Prova la calibrazione del centro; se torna, il potenziometro è consumato.' : ''}</p></div>`;
      }
      this.box(html + '</div>'); this.updDZ(); this.updVerdicts(); onDone && onDone();
    };
  },

  circ(onDone, auto = true) {
    const sides = this.sides();
    sides.forEach(s => App.tr[s].clearCirc());
    this.box(`<div class="big-instr">Ruota lentamente gli analogici <u>tenendoli al bordo</u>: 3 giri in senso orario e 3 antiorario</div><div class="sp"></div><div id="circProg" class="row"></div><div class="sp"></div><button class="btn" id="circEnd">Termina e valuta</button>`);
    const upd = () => {
      let ok = true, html = '';
      for (const s of sides) {
        const tr = App.tr[s], st = tr.circStats(), cw = tr.rotCW / 360, ccw = tr.rotCCW / 360;
        html += `<span class="tag">${this.name(s)}: copertura ${pct(st.cov, 0)} · orari ${cw.toFixed(1)} · antiorari ${ccw.toFixed(1)}</span>`;
        if (!(st.cov >= 0.97 && cw >= 2.5 && ccw >= 2.5)) ok = false;
      }
      const e = $('#circProg'); if (e) e.innerHTML = html;
      return ok;
    };
    let tt = 0;
    const off = this.listen(f => { if (f.t - tt > 200) { tt = f.t; if (upd() && auto) { off(); this.test = null; finish(); } } });
    this.test = { kind: 'circ', off };
    $('#circEnd').onclick = () => { off(); this.test = null; finish(); };
    const finish = () => {
      let html = '<div class="grid g2">';
      for (const s of sides) {
        const st = App.tr[s].circStats();
        if (st.n < 8) { html += `<div class="card"><h4>${this.name(s)}</h4><p class="muted">Dati insufficienti: ruota lo stick al bordo.</p></div>`; continue; }
        const minDir = st.dirs.reduce((a, b) => (b.r < a.r ? b : a));
        let v = 'ok'; const why = [];
        if (st.holes.length > 2) { v = 'fail'; why.push('buchi nel bordo verso ' + st.holes.slice(0, 4).map(a => Math.round(a) + '°').join(', ') + ' (pista o molla danneggiata)'); }
        if (minDir.r < 0.9) { v = 'fail'; why.push(`non arriva al bordo verso ${minDir.name} (${pct(minDir.r, 0)}): serve la calibrazione del range`); }
        else if (minDir.r < 0.97 && v === 'ok') { v = 'warn'; why.push(`verso ${minDir.name} arriva solo al ${pct(minDir.r, 0)}`); }
        if (st.rms > 0.16 && v === 'ok') { v = 'warn'; why.push('forma molto irregolare'); }
        if (st.cov < 0.9) { v = v === 'ok' ? 'warn' : v; why.push('giro incompleto (copertura ' + pct(st.cov, 0) + ')'); }
        App.lastCirc = App.lastCirc || {}; App.lastCirc[s] = st;
        Results.set('st' + s + 'circ', this.name(s), 'Circolarità e range', v, 'errore ' + pct(st.rms), (why.join('; ') || 'bordo regolare') + ` · min ${pct(st.min, 0)} max ${pct(st.max, 0)}`);
        html += `<div class="card"><div class="hd"><h4>${this.name(s)}</h4>${verdictEl(v)}</div><div class="stats">
          <div class="stat"><b>${pct(st.rms)}</b><span>errore circolarità</span></div><div class="stat"><b>${pct(st.min, 0)}</b><span>raggio minimo</span></div>
          <div class="stat"><b>${pct(st.max, 0)}</b><span>raggio massimo</span></div><div class="stat"><b>${st.holes.length}</b><span>settori con buchi</span></div></div>
          <div class="sp"></div><div class="row">${st.dirs.map(d => `<span class="tag">${d.ar} ${pct(d.r, 0)}</span>`).join('')}</div>
          <p class="muted">${why.length ? esc(why.join('. ')) + '.' : 'Il bordo è regolare in tutte le direzioni.'} ${App.drv.family === 'sony' ? 'I controller Sony di fabbrica stanno intorno al 10%.' : ''}</p></div>`;
      }
      this.box(html + '</div>'); this.updDZ(); this.updVerdicts(); onDone && onDone();
    };
  },

  snap(onDone) {
    const sides = this.sides(); App.snap = { L: null, R: null };
    const pr = new PushRelease(sides, (dir, fin) => { if (fin) { off(); this.test = null; finish(); } else draw(); });
    const draw = () => {
      const [deg, name, ar] = pr.target();
      this.box(`<div class="big-instr"><div class="arrow">${ar}</div>Spingi ${sides.length > 1 ? '<u>entrambi</u> gli analogici' : 'l’analogico'} verso <b>${name}</b> fino in fondo e <b>lascia andare</b></div><div class="sp"></div><div class="prog"><i style="width:${pct(pr.dir / 8)}"></i></div><div class="dim" id="snapSt" style="margin-top:6px"></div>`);
      App.snapTarget = deg;
    };
    draw();
    const off = this.listen(f => { pr.feed(f); const e = $('#snapSt'); if (e) e.textContent = sides.map((s, i) => this.name(s) + ': ' + ({ push: 'spingi', release: 'rilascia', ok: 'fatto ✓' }[pr.progress()[i]] || '')).join(' · '); });
    this.test = { kind: 'snap', off: () => { off(); App.snapTarget = null; } };
    const finish = () => {
      App.snapTarget = null;
      let html = '<div class="grid g2">';
      for (const s of sides) {
        const pts = pr.results[s], r = snapAnalyze(pts); App.snap[s] = r ? Object.assign(r, { pts }) : null; if (!r) continue;
        const why = r.v === 'ok' ? 'La molla riporta lo stick sempre nello stesso punto.' : r.v === 'warn' ? 'Lo stick torna in punti un po’ diversi a seconda della direzione: è normale su moduli usati, valuta una zona morta un po’ più ampia.' : 'Isteresi forte: lo stick non torna al centro in modo affidabile. Calibrare non basta, va sostituito il modulo (o la molla).';
        Results.set('st' + s + 'snap', this.name(s), 'Ritorno al centro (isteresi)', r.v, 'dispersione ' + pct(r.spread), 'massimo scostamento ' + pct(r.maxOff));
        html += `<div class="card"><div class="hd"><h4>${this.name(s)}</h4>${verdictEl(r.v)}</div><div class="stats"><div class="stat"><b>${pct(r.spread)}</b><span>dispersione</span></div><div class="stat"><b>${pct(r.maxOff)}</b><span>scostamento max</span></div></div><p class="muted">${why}</p></div>`;
      }
      this.box(html + '</div>'); this.updDZ(); this.updVerdicts(); onDone && onDone();
    };
  },

  smooth(onDone) {
    const sides = this.sides(); sides.forEach(s => { App.tr[s].anoms = []; App.tr[s].smoothOn = true; });
    const t0 = now();
    this.box(`<div class="big-instr">Muovi <u>lentamente</u>: prima giri al bordo, poi da sinistra a destra e dall’alto in basso passando per il centro</div><div class="sp"></div><div id="smSt" class="row"></div><div class="sp"></div><button class="btn pri" id="smEnd" disabled>Termina (min. 20 s)</button>`);
    let tt = 0;
    const off = this.listen(f => {
      if (f.t - tt < 250) return; tt = f.t;
      const el = $('#smSt'); if (el) el.innerHTML = sides.map(s => `<span class="tag">${this.name(s)}: ${App.tr[s].anoms.length} anomalie</span>`).join('') + `<span class="tag">${((f.t - t0) / 1000).toFixed(0)} s</span>`;
      const b = $('#smEnd'); if (b && f.t - t0 > 20000) b.disabled = false;
    });
    const end = () => { off(); sides.forEach(s => App.tr[s].smoothOn = false); this.test = null; };
    this.test = { kind: 'smooth', off: end };
    $('#smEnd').onclick = () => {
      end();
      let html = '<div class="grid g2">';
      for (const s of sides) {
        const n = App.tr[s].anoms.length, v = n === 0 ? 'ok' : n <= 2 ? 'warn' : 'fail';
        Results.set('st' + s + 'smooth', this.name(s), 'Punti morti e salti', v, n + ' anomalie', n ? 'Salti di lettura durante movimenti lenti: pista del potenziometro sporca/usurata o saldatura difettosa' : 'Lettura continua, nessun salto');
        html += `<div class="card"><div class="hd"><h4>${this.name(s)}</h4>${verdictEl(v)}</div><p class="muted">${n ? `Trovate <b>${n}</b> anomalie (crocette arancioni sul grafico). Se si ripetono sempre nello stesso punto, il potenziometro è danneggiato: pulizia con spray per contatti o sostituzione del modulo.` : 'Nessun salto: le piste resistive leggono in modo continuo.'}</p></div>`;
      }
      this.box(html + '</div>'); this.updVerdicts(); onDone && onDone();
    };
  },

  updDZ() {
    const out = [];
    for (const s of this.sides()) {
      const r = App.rest[s], sn = App.snap[s], c = App.lastCirc && App.lastCirc[s];
      if (!r && !sn) continue;
      const inner = Math.max(r ? r.off + r.p2p / 2 : 0, sn ? sn.maxOff : 0) * 1.15 + this.lsb();
      const dz = Math.ceil(inner * 100);
      const outer = c ? Math.max(0, Math.ceil((1 - Math.min(...c.dirs.map(d => d.r))) * 100)) : null;
      out.push(`<div class="row"><b style="width:120px">${this.name(s)}</b><span class="tag">zona morta interna ≈ <b>${dz}%</b></span>${outer != null ? `<span class="tag">zona morta esterna ≈ <b>${outer}%</b></span>` : ''}</div>`);
      Results.set('st' + s + 'dz', this.name(s), 'Zona morta consigliata', 'info', dz + '%' + (outer != null ? ' / est. ' + outer + '%' : ''), 'Valore minimo da impostare nel gioco o in Steam Input per eliminare il drift');
    }
    $('#dzBox').innerHTML = out.length ? out.join('<div class="sp"></div>') + '<p class="dim" style="font-size:12px">Interna: il minimo per non avere movimenti fantasma. Esterna: quanto manca per arrivare al 100% nella direzione peggiore.</p>' : 'Esegui i test 1 e 3 per calcolarla.';
  },
  updVerdicts() { for (const s of ['L', 'R']) { const v = Results.areaVerdict(this.name(s)); setVerdict('#v' + s, v || 'none'); } },

  draw() {
    const f = App.cur; if (!f) return;
    for (const s of this.sides()) {
      const o = {};
      if (App.snap[s] && App.snap[s].pts) o.rest = App.snap[s].pts;
      if (App.snapTarget != null) o.target = App.snapTarget;
      App.drawStick($('#s' + s), App.tr[s], f[s], App.zoom[s], o);
      if (!this._st || now() - this._st > 150) {
        const p = f[s], tr = App.tr[s], st = tr.circStats();
        statBoxes($('#stats' + s), [['X', f3(p.x)], ['Y', f3(p.y)], ['raggio', pct(Math.hypot(p.x, p.y), 1)],
          ['grezzo', App.drv.rawMax > 1 ? p.rx + ' / ' + p.ry : '—'], ['circolarità', st.rms != null ? pct(st.rms) : '—'], ['valori distinti X/Y', tr.rawX.size + '/' + tr.rawY.size]]);
      }
    }
    if (!this._st || now() - this._st > 150) this._st = now();
  }
};
