/* ============================ ALTRI TEST ============================ */
const DS5_FX = {
  off: [0x00], leggero: [0x02, 10, 80, 150], medio: [0x02, 15, 100, 200], duro: [0x02, 20, 120, 255],
  resistenza: [0x01, 0x20, 0xFF], vibrazione: [0x06, 0x0F, 0xC0, 0x20]
};
const Tests = {
  rum: { L: 0, R: 0 }, _rt: null,
  onAttach(d) {
    const c = d.caps;
    $('#rumbleNA').style.display = c.rumble ? 'none' : ''; $('#rumbleUI').style.display = c.rumble ? '' : 'none';
    $('#imuNA').style.display = c.imu ? 'none' : ''; $('#imuUI').style.display = c.imu ? '' : 'none';
    $('#touchNA').style.display = c.touch ? 'none' : ''; $('#touchUI').style.display = c.touch ? '' : 'none';
    setVerdict('#vImu', 'none'); setVerdict('#vTouch', 'none'); setVerdict('#vLink', 'none'); setVerdict('#vL', 'none'); setVerdict('#vR', 'none'); setVerdict('#vTL', 'none'); setVerdict('#vTR', 'none');
    $('#stestBox').innerHTML = ''; $('#dzBox').textContent = 'Esegui i test 1 e 3 per calcolarla.'; $('#cabRes').textContent = '—'; $('#imuStats').innerHTML = '';
    this.buildTrigFx(d); this.buildLights(d);
    $('#rmL').value = 0; $('#rmR').value = 0; $('#rmLv').textContent = 0; $('#rmRv').textContent = 0;
  },
  /* ---- vibrazione ---- */
  initRumble() {
    const send = () => { const d = App.drv; if (!d) return; d.rumble(this.rum.L, this.rum.R).catch(e => console.warn(e)); };
    for (const s of ['L', 'R']) $('#rm' + s).oninput = e => { this.rum[s] = +e.target.value; $('#rm' + s + 'v').textContent = e.target.value; send(); };
    $$('[data-rm]').forEach(b => b.onclick = async () => {
      const d = App.drv; if (!d) return; const k = b.dataset.rm; clearTimeout(this._rt); clearInterval(this._sw);
      if (k === 'stop') { await d.rumble(0, 0); return; }
      if (k === 'sweep') { let v = 0, phase = 0; this._sw = setInterval(() => { v += 12; if (v > 255) { v = 0; phase++; } if (phase > 1) { clearInterval(this._sw); d.rumble(0, 0); return; } d.rumble(phase === 0 ? v : 0, phase === 1 ? v : 0); }, 120); return; }
      await d.rumble(k !== 'R' ? 255 : 0, k !== 'L' ? 255 : 0);
      this._rt = setTimeout(() => d.rumble(0, 0), 1000);
    });
    $$('[data-rmv]').forEach(b => b.onclick = () => {
      const [s, v] = b.dataset.rmv.split(':');
      Results.set('rum' + s, 'Vibrazione', 'Motore ' + (s === 'L' ? 'sinistro (pesante)' : 'destro (leggero)'), v, { ok: 'funziona', warn: 'debole/rumoroso', fail: 'non funziona' }[v], v === 'fail' ? 'Controlla saldature e connettore del motore, poi il motore stesso con 3 V' : v === 'warn' ? 'Possibile massa eccentrica allentata o spazzole consumate' : '');
      toast('Esito registrato.', 'ok', 1500);
    });
  },
  buildTrigFx(d) {
    const box = $('#trigFx'), card = $('#trigRumbleCard'); box.innerHTML = '';
    if (d.caps.adaptive) {
      $('#trCardTitle').textContent = 'Grilletti adattivi (DualSense)';
      box.append(h('p', { class: 'muted', style: 'margin-top:0' }, 'Scegli un effetto e premi L2/R2: devi sentire la resistenza. Se un grilletto resta sempre “libero”, il motorino o gli ingranaggi del grilletto sono guasti.'));
      for (const side of ['L', 'R']) {
        const row = h('div', { class: 'row', style: 'margin-bottom:8px' }, h('b', { style: 'width:30px' }, side + '2'));
        for (const [k, v] of Object.entries(DS5_FX)) row.append(h('button', { class: 'btn sm', onclick: () => d.trigFx(side === 'L' ? v : null, side === 'R' ? v : null).catch(e => toast(esc(e.message), 'fail')) }, k));
        box.append(row);
      }
      box.append(h('div', { class: 'sp' }), h('h4', {}, 'Esito'));
      for (const side of ['L', 'R']) box.append(h('div', { class: 'row', style: 'margin-bottom:6px' }, h('span', { style: 'width:80px' }, side + '2'),
        ...[['ok', 'Resistenza OK', 'okb'], ['warn', 'Debole / rumore', ''], ['fail', 'Nessun effetto', 'danger']].map(([v, t, cl]) => h('button', { class: 'btn sm ' + cl, onclick: () => { Results.set('adapt' + side, 'Vibrazione', 'Grilletto adattivo ' + side + '2', v, t, v === 'fail' ? 'Motore o ingranaggi del grilletto da verificare' : ''); toast('Esito registrato.', 'ok', 1500); } }, t))));
      card.style.display = '';
    } else if (d.caps.trigRumble) {
      $('#trCardTitle').textContent = 'Vibrazione nei grilletti (Xbox)';
      box.append(h('p', { class: 'muted', style: 'margin-top:0' }, 'I controller Xbox One/Series hanno un motorino in ciascun grilletto.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => d.trigRumble(1, 0) }, 'Grilletto sinistro'), h('button', { class: 'btn', onclick: () => d.trigRumble(0, 1) }, 'Grilletto destro')),
        h('div', { class: 'sp' }));
      for (const side of ['L', 'R']) box.append(h('div', { class: 'row', style: 'margin-bottom:6px' }, h('span', { style: 'width:80px' }, side === 'L' ? 'LT' : 'RT'),
        ...[['ok', 'Funziona', 'okb'], ['fail', 'Non va', 'danger']].map(([v, t, cl]) => h('button', { class: 'btn sm ' + cl, onclick: () => { Results.set('trum' + side, 'Vibrazione', 'Motore grilletto ' + (side === 'L' ? 'LT' : 'RT'), v, t); toast('Esito registrato.', 'ok', 1500); } }, t))));
      card.style.display = '';
    } else card.style.display = 'none';
  },
  /* ---- luci ---- */
  buildLights(d) {
    const box = $('#lightUI'); box.innerHTML = ''; box.className = '';
    const c = d.caps; if (!c.light && !c.player && !c.mute) { box.className = 'muted'; box.textContent = 'Non disponibile per questo controller.'; return; }
    if (c.light) {
      const col = h('input', { type: 'color', value: '#0040ff', oninput: e => { const v = e.target.value; d.light(parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)).catch(() => { }); } });
      box.append(h('div', { class: 'row' }, h('span', { style: 'width:120px' }, 'Barra luminosa'), col,
        ...[['Rosso', [255, 0, 0]], ['Verde', [0, 255, 0]], ['Blu', [0, 0, 255]], ['Bianco', [255, 255, 255]], ['Spenta', [0, 0, 0]]].map(([n, rgb]) => h('button', { class: 'btn sm', onclick: () => d.light(...rgb) }, n)),
        h('button', { class: 'btn sm', onclick: async () => { for (const rgb of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]]) { await d.light(...rgb); await sleep(700); } await d.light(0, 0, 64); } }, 'Ciclo RGB')));
      box.append(h('p', { class: 'dim', style: 'font-size:12px' }, 'Nel ciclo RGB ogni colore deve essere pieno: se manca il rosso, il verde o il blu, un LED o la sua resistenza sono guasti.'));
    }
    if (c.player) {
      const n = d.family === 'nintendo' ? 4 : 5; let mask = 0;
      const row = h('div', { class: 'row ledbox' }, h('span', { style: 'width:120px' }, 'LED giocatore'));
      for (let i = 0; i < n; i++) row.append(h('label', {}, h('input', { type: 'checkbox', onchange: e => { mask = e.target.checked ? mask | (1 << i) : mask & ~(1 << i); d.playerLeds(mask); } }), String(i + 1)));
      row.append(h('button', { class: 'btn sm', onclick: () => d.playerLeds((1 << n) - 1) }, 'Tutti'), h('button', { class: 'btn sm', onclick: () => d.playerLeds(0) }, 'Nessuno'));
      box.append(h('div', { class: 'sp' }), row);
    }
    if (c.mute) box.append(h('div', { class: 'sp' }), h('div', { class: 'row' }, h('span', { style: 'width:120px' }, 'LED microfono'), ...[['Spento', 0], ['Acceso', 1], ['Lampeggia', 2]].map(([t, v]) => h('button', { class: 'btn sm', onclick: () => d.muteLed(v) }, t))));
    box.append(h('div', { class: 'sp' }), h('h4', {}, 'Esito'), h('div', { class: 'row' },
      ...[['ok', 'Tutti i LED OK', 'okb'], ['warn', 'Un colore/LED debole', ''], ['fail', 'LED guasto', 'danger']].map(([v, t, cl]) => h('button', { class: 'btn sm ' + cl, onclick: () => { Results.set('leds', 'Luci e audio', 'LED', v, t); toast('Esito registrato.', 'ok', 1500); } }, t))));
  },
  /* ---- audio ---- */
  initAudio() {
    $('#audScan').onclick = () => this.scanAudio();
    $('#audTone').onclick = () => this.tone();
    $('#audMic').onclick = () => this.mic();
    $$('[data-aud]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.aud.split(':'); Results.set('aud' + k, 'Luci e audio', k === 'out' ? 'Uscita audio (jack/altoparlante)' : 'Microfono', v, v === 'ok' ? 'funziona' : 'non funziona'); toast('Esito registrato.', 'ok', 1500); });
  },
  async scanAudio() {
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); } catch (e) { toast('Permesso microfono negato: senza permesso il browser non mostra i nomi dei dispositivi.', 'warn'); }
    const devs = await navigator.mediaDevices.enumerateDevices();
    const re = /wireless controller|dualsense|dualshock|sony|controller/i;
    for (const [sel, kind] of [['#audOut', 'audiooutput'], ['#audIn', 'audioinput']]) {
      const el = $(sel); el.innerHTML = '';
      const l = devs.filter(d => d.kind === kind);
      l.forEach(d => el.append(h('option', { value: d.deviceId }, (re.test(d.label) ? '' : '') + (d.label || 'dispositivo'))));
      const m = l.find(d => re.test(d.label)); if (m) el.value = m.deviceId;
    }
    toast('Dispositivi aggiornati. Se il controller non compare, collegalo via USB.', 'info');
  },
  async tone() {
    try {
      const ac = new AudioContext(), osc = ac.createOscillator(), g = ac.createGain(), dst = ac.createMediaStreamDestination();
      osc.frequency.value = 660; g.gain.value = 0; osc.connect(g); g.connect(dst);
      const a = new Audio(); const out = $('#audOut').value;
      if (out && a.setSinkId) await a.setSinkId(out);
      a.srcObject = dst.stream; await a.play(); osc.start();
      const t = ac.currentTime; g.gain.linearRampToValueAtTime(0.8, t + 0.05);
      osc.frequency.setValueAtTime(660, t); osc.frequency.setValueAtTime(880, t + 0.4); osc.frequency.setValueAtTime(1100, t + 0.8);
      g.gain.linearRampToValueAtTime(0.8, t + 1.15); g.gain.linearRampToValueAtTime(0, t + 1.3);
      setTimeout(() => { osc.stop(); a.pause(); ac.close(); }, 1500);
    } catch (e) { toast('Impossibile riprodurre: ' + esc(e.message), 'fail'); }
  },
  async mic() {
    if (this._mic) { this._mic.stream.getTracks().forEach(t => t.stop()); this._mic.ac.close(); this._mic = null; $('#audMic').textContent = 'Ascolta'; $('#micLvl').style.width = '0'; return; }
    try {
      const id = $('#audIn').value;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { exact: id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : true });
      const ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
      this._mic = { stream, ac, an, buf: new Float32Array(1024) }; $('#audMic').textContent = 'Stop';
    } catch (e) { toast('Microfono non disponibile: ' + esc(e.message), 'fail'); }
  },
  micTick() {
    const m = this._mic; if (!m) return; m.an.getFloatTimeDomainData(m.buf);
    let s = 0; for (const v of m.buf) s += v * v; const rms = Math.sqrt(s / m.buf.length);
    $('#micLvl').style.width = pct(Math.min(1, rms * 6), 0);
  },
  /* ---- grilletti ---- */
  drawTriggers() {
    for (const s of ['L', 'R']) {
      const tt = App.trig[s], cv = $('#t' + s), ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
      ctx.clearRect(0, 0, W, H); ctx.fillStyle = PAL.screen; ctx.fillRect(0, 0, W, H);
      const top = 60, bw = W / 256;
      for (let i = 0; i < 256; i++) { ctx.fillStyle = tt.hits[i] ? PAL.teal : (i >= tt.min && i <= tt.max ? '#2A2236' : PAL.cell); ctx.fillRect(i * bw, 4, Math.max(1, bw - 0.3), top - 8); }
      const cur = App.cur && App.cur.trig ? (s === 'L' ? App.cur.trig.rl : App.cur.trig.rr) : 0;
      ctx.fillStyle = PAL.acc; ctx.fillRect(cur * bw - 1, 0, 3, top);
      ctx.strokeStyle = PAL.grid; ctx.beginPath(); ctx.moveTo(0, top + 2); ctx.lineTo(W, top + 2); ctx.stroke();
      const hs = tt.hist; if (hs.length > 1) {
        const t1 = hs[hs.length - 1][0]; ctx.strokeStyle = PAL.acc; ctx.lineWidth = 2; ctx.beginPath();
        hs.forEach(([t, v], i) => { const x = W - (t1 - t) / 6000 * W, y = H - 4 - v / 255 * (H - top - 10); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); ctx.lineWidth = 1;
      }
      ctx.fillStyle = PAL.text; ctx.font = 'bold 22px DSEG7, ' + FONT; ctx.fillText(cur, 10, H - 12);
      const st = tt.stats();
      if (!this._ts || now() - this._ts > 200) {
        statBoxes($('#tstats' + s), [['minimo (riposo)', st.rest, st.rest > 4 ? 'warn' : ''], ['massimo', tt.seen ? st.max : '—', st.max < 250 && tt.seen ? 'warn' : ''], ['copertura corsa', pct(st.cov, 0)], ['pressioni', st.presses], ['incoerenze dig./anal.', st.mismatch, st.mismatch > 3 ? 'warn' : '']]);
        if (st.v !== 'none') {
          setVerdict('#vT' + s, st.v);
          const key = 'trig' + s + st.v + st.why.join();
          if (this['_tk' + s] !== key) { this['_tk' + s] = key; Results.set('trig' + s, 'Grilletti', 'Grilletto ' + (s === 'L' ? 'sinistro' : 'destro'), st.v, `0–${st.max}`, st.why.join('; ') || 'corsa completa, ritorna a zero'); }
        }
      }
    }
    if (!this._ts || now() - this._ts > 200) this._ts = now();
  },
  /* ---- IMU ---- */
  drawImu() {
    const cv = $('#imuC'), ctx = cv.getContext('2d'), W = cv.width, H = cv.height, hs = App.imu.hist;
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = PAL.screen; ctx.fillRect(0, 0, W, H);
    const half = H / 2, cols = [PAL.fail, PAL.ok, PAL.blue];
    ctx.strokeStyle = PAL.grid; ctx.beginPath(); ctx.moveTo(0, half / 2); ctx.lineTo(W, half / 2); ctx.moveTo(0, half + half / 2); ctx.lineTo(W, half + half / 2); ctx.moveTo(0, half); ctx.lineTo(W, half); ctx.stroke();
    ctx.fillStyle = PAL.dim; ctx.font = '13px ' + FONT; ctx.fillText('giroscopio ±500 °/s', 6, 14); ctx.fillText('accelerometro ±2 g', 6, half + 14);
    if (hs.length > 1) {
      const t1 = hs[hs.length - 1][0];
      for (let k = 0; k < 6; k++) {
        const sc = k < 3 ? 500 : 2, base = k < 3 ? half / 2 : half + half / 2;
        ctx.strokeStyle = cols[k % 3]; ctx.beginPath();
        hs.forEach((r, i) => { const x = W - (t1 - r[0]) / 5000 * W, y = base - clamp(r[1 + k] / sc, -1, 1) * (half / 2 - 4); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
      }
    }
    const f = App.cur; if (f && f.imu) this.drawCube(f.imu);
    const I = App.imu, ax = ['X', 'Y', 'Z'];
    if (!this._is || now() - this._is > 300) {
      this._is = now();
      const moved = I.gMax.map(v => v > 60), tilt = [0, 1, 2].map(i => I.aMax[i] > 0.7 && I.aMin[i] < -0.7);
      const live = this._imuRest ? this._imuRest : null;
      statBoxes($('#imuStats'), [...ax.map((a, i) => ['gyro ' + a + ' mosso', moved[i] ? '✓' : '—', moved[i] ? 'ok' : '']), ...ax.map((a, i) => ['acc ' + a + ' ±1 g', tilt[i] ? '✓' : '—', tilt[i] ? 'ok' : '']),
        ...(live ? [['bias gyro max', Math.max(...live.bias.map(Math.abs)).toFixed(2) + ' °/s'], ['|acc| a riposo', live.g.toFixed(3) + ' g']] : [])]);
      if (moved.every(Boolean) && tilt.every(Boolean) && !this._imuMoveDone) { this._imuMoveDone = true; Results.set('imuMove', 'Giroscopio', 'Tutti gli assi rispondono al movimento', 'ok', '6/6 assi'); }
    }
  },
  drawCube(imu) {
    const cv = $('#imuCube'), ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    const [ax, ay, az] = imu.a; const pitch = Math.atan2(-az, Math.hypot(ax, ay)) || 0, roll = Math.atan2(ax, ay) || 0;
    this._cp = this._cp == null ? pitch : this._cp * 0.8 + pitch * 0.2; this._cr = this._cr == null ? roll : this._cr * 0.8 + roll * 0.2;
    const P = this._cp, Rr = this._cr;
    const v = [[-1, -0.25, -0.6], [1, -0.25, -0.6], [1, 0.25, -0.6], [-1, 0.25, -0.6], [-1, -0.25, 0.6], [1, -0.25, 0.6], [1, 0.25, 0.6], [-1, 0.25, 0.6]].map(([x, y, z]) => {
      let y1 = y * Math.cos(P) - z * Math.sin(P), z1 = y * Math.sin(P) + z * Math.cos(P);
      let x2 = x * Math.cos(Rr) - y1 * Math.sin(Rr), y2 = x * Math.sin(Rr) + y1 * Math.cos(Rr);
      const s = 70 / (3.2 + z1) * 3.2; return [W / 2 + x2 * s, H / 2 + y2 * s];
    });
    ctx.clearRect(0, 0, W, H); ctx.strokeStyle = PAL.acc; ctx.lineWidth = 2;
    for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) { ctx.beginPath(); ctx.moveTo(...v[a]); ctx.lineTo(...v[b]); ctx.stroke(); }
    ctx.lineWidth = 1;
  },
  imuRest(onDone) {
    if (!App.drv || !App.drv.caps.imu) return;
    const S = []; let t0 = null; setVerdict('#vImu', 'info', 'misuro…');
    const off = Sticks.listen(f => {
      if (!f.imu) return; if (t0 == null) t0 = f.t;
      S.push([f.t, ...f.imu.g, ...f.imu.a]);
      if (f.t - t0 > 4000) {
        off(); const r = imuRestAnalyze(S); this._imuRest = r; if (!r) return;
        setVerdict('#vImu', r.v);
        Results.set('imuRest', 'Giroscopio', 'Sensori a riposo', r.v, 'bias ' + Math.max(...r.bias.map(Math.abs)).toFixed(1) + ' °/s · ' + r.g.toFixed(2) + ' g', r.why.join('; ') || 'giroscopio stabile, accelerometro corretto');
        onDone && onDone();
      }
    });
  },
  /* ---- connessione ---- */
  drawLink() {
    const cv = $('#linkC'), ctx = cv.getContext('2d'), W = cv.width, H = cv.height, L = App.link, hs = L.hzHist;
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = PAL.screen; ctx.fillRect(0, 0, W, H);
    const mx = Math.max(100, ...hs) * 1.15;
    ctx.strokeStyle = PAL.grid; ctx.fillStyle = PAL.dim; ctx.font = '12px ' + FONT;
    for (const g of [0.25, 0.5, 0.75]) { const y = H - g * H; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); ctx.fillText(Math.round(mx * g) + ' Hz', 4, y - 3); }
    ctx.strokeStyle = PAL.teal; ctx.lineWidth = 2; ctx.beginPath(); hs.forEach((v, i) => { const x = i / 119 * W, y = H - v / mx * H; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); ctx.lineWidth = 1;
    if (!this._ls || now() - this._ls > 400) {
      this._ls = now();
      const iv = L.intervals(), gp = App.drv.model === 'GP';
      const r = L.rate(), jit = std(iv), mg = iv.length ? Math.max(...iv) : 0;
      statBoxes($('#linkStats'), [['frequenza', r.toFixed(0) + ' Hz'], ['intervallo medio', (iv.length ? mean(iv) : 0).toFixed(2) + ' ms'], ['jitter', jit.toFixed(2) + ' ms'], ['pausa max (3 s)', mg.toFixed(0) + ' ms', mg > 100 && !gp ? 'warn' : '']]);
      if (gp) setVerdict('#vLink', 'info', 'misura indicativa');
      else if (r > 0) setVerdict('#vLink', r > 100 || App.drv.family === 'nintendo' ? 'ok' : 'warn', r.toFixed(0) + ' Hz');
    }
  },
  cable() {
    const d = App.drv; if (!d) { toast('Collega prima un controller.', 'warn'); return; }
    const dur = +$('#cabDur').value * 1000, L = App.link;
    L.cab = { n: 0, gaps: [], maxGap: 0, lost: 0, t0: now() };
    $('#cabStart').disabled = true; $('#cabRes').innerHTML = '<span class="info">Test in corso: muovi il cavo vicino al connettore…</span>';
    const tick = setInterval(() => {
      const k = (now() - L.cab.t0) / dur; $('#cabProg').style.width = pct(Math.min(1, k));
      if (k >= 1 || !App.drv) {
        clearInterval(tick); $('#cabStart').disabled = false;
        const c = L.cab; L.cab = null; const lost = c.lost || !App.drv;
        const gp = d.model === 'GP', big = c.gaps.filter(g => g > 250).length, mid = c.gaps.filter(g => g > 40).length;
        let v = lost ? 'fail' : gp ? (c.maxGap > 1500 ? 'warn' : 'ok') : big ? 'fail' : mid > 2 ? 'warn' : 'ok';
        const txt = lost ? 'Il controller si è <b>scollegato</b>: connettore o cavo difettoso.' : gp ? 'Nessuna disconnessione. (Con la Gamepad API le micro-interruzioni non sono misurabili.)' : big ? `<b>${big}</b> interruzioni lunghe (>250 ms): contatto intermittente sul connettore.` : mid > 2 ? `${mid} piccole pause (>40 ms): verifica cavo e saldature.` : 'Nessun pacchetto perso: connettore e cavo OK.';
        $('#cabRes').innerHTML = verdictEl(v) + ' ' + txt + `<div class="dim" style="margin-top:6px">${c.n} pacchetti · pausa massima ${c.maxGap.toFixed(0)} ms</div>`;
        Results.set('cable', 'Connessione', 'Test cavo/connettore (' + (dur / 1000) + ' s)', v, lost ? 'disconnesso' : 'pausa max ' + c.maxGap.toFixed(0) + ' ms', txt.replace(/<[^>]+>/g, ''));
        if (App.drv && !gp) { const r = App.link.rate(); Results.set('rate', 'Connessione', 'Frequenza di aggiornamento', 'info', r.toFixed(0) + ' Hz', d.conn); }
      }
    }, 100);
  }
};
