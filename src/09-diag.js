/* ============================ LOG DIAGNOSTICO ============================ */
/* Registra ciò che passa tra browser e controller: pacchetti in ingresso, report in uscita,
   feature report inviati e ricevuti, errori e passi dell'interfaccia. Il file serve a
   correggere TotorTool su controller veri. */
const Diag = {
  on: false, ev: [], t0: 0, max: 120000, timer: null, trunc: false,
  hex(d) {
    if (d == null) return null;
    const u = d instanceof DataView ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : Uint8Array.from(d);
    let s = ''; for (const b of u) s += (b < 16 ? '0' : '') + b.toString(16); return s;
  },
  log(type, id, data, note) {
    if (!this.on) return;
    if (this.ev.length >= this.max) { this.trunc = true; return; }
    const e = [+(now() - this.t0).toFixed(2), type, id == null ? null : id, typeof data === 'string' ? data : this.hex(data)];
    if (note) e.push(String(note).slice(0, 300));
    this.ev.push(e);
  },
  ui(text) { if (this.on) this.log('ui', null, null, String(text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()); },
  wrapDevice(dev) {
    if (!dev || dev.__totorWrapped) return; dev.__totorWrapped = true;
    const wrap = (name, fn) => { if (typeof dev[name] === 'function') { const orig = dev[name].bind(dev); dev[name] = fn(orig); } };
    wrap('sendReport', o => (id, d) => { this.log('out', id, d); return o(id, d).catch(e => { this.log('err', id, null, 'sendReport: ' + e.message); throw e; }); });
    wrap('sendFeatureReport', o => (id, d) => { this.log('fset', id, d); return o(id, d).catch(e => { this.log('err', id, null, 'sendFeatureReport: ' + e.message); throw e; }); });
    wrap('receiveFeatureReport', o => id => o(id).then(v => { this.log('fget', id, v); return v; }, e => { this.log('err', id, null, 'receiveFeatureReport: ' + e.message); throw e; }));
  },
  start() {
    const sec = +$('#diagDur').value || 30;
    this.ev = []; this.trunc = false; this.t0 = now(); this.on = true; this.sec = sec; this.started = new Date();
    this.log('ui', null, null, 'inizio registrazione' + (App.drv ? ' · ' + App.drv.name + ' (' + App.drv.conn + ')' : ' · nessun controller collegato'));
    $('#recChip').classList.add('on'); $('#diagStart').disabled = true; $('#diagStop').disabled = false;
    $('#diagRes').innerHTML = '<span class="muted">Registrazione in corso: usa il controller e ripeti l’operazione che non funziona.</span>';
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      const el = (now() - this.t0) / 1000, left = Math.max(0, sec - el);
      $('#recTime').textContent = Math.floor(left / 60) + ':' + String(Math.floor(left % 60)).padStart(2, '0');
      $('#diagProg').style.width = pct(Math.min(1, el / sec), 0);
      $('#diagCount').textContent = this.ev.length + ' eventi';
      if (left <= 0) this.stop();
    }, 250);
    toast('Registrazione del log avviata (' + sec + ' s).', 'info', 2500);
  },
  stop() {
    if (!this.on) return;
    this.log('ui', null, null, 'fine registrazione'); this.on = false; clearInterval(this.timer);
    $('#recChip').classList.remove('on'); $('#diagStart').disabled = false; $('#diagStop').disabled = true; $('#diagProg').style.width = '100%';
    const anon = $('#diagAnon').checked, file = this.build(anon);
    const d = App.drv, name = `totortool-log-${(d ? d.model : 'nessun-controller').toLowerCase()}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    download(name, JSON.stringify(file), 'application/json');
    const kb = Math.round(JSON.stringify(file).length / 1024);
    $('#diagRes').innerHTML = verdictEl('ok', 'Log salvato') + ` <span class="muted">${esc(name)} · ${file.events.length} eventi · ${kb} KB${this.trunc ? ' · troncato al limite' : ''}${anon ? ' · MAC e seriale nascosti' : ''}</span>`;
  },
  secrets() {
    const d = App.drv, out = []; if (!d) return out;
    const hexOf = a => a.map(b => (b < 16 ? '0' : '') + b.toString(16)).join('');
    if (d.mac) { const b = d.mac.split(':').map(x => parseInt(x, 16)); if (b.length === 6 && b.every(x => x >= 0)) { out.push(hexOf(b), hexOf(b.slice().reverse())); } }
    if (d.serial) out.push(hexOf([...new TextEncoder().encode(d.serial)]));
    return out.filter(s => s && s.length >= 8);
  },
  build(anon) {
    const d = App.drv, sec = anon ? this.secrets() : [];
    const mask = s => { if (typeof s !== 'string') return s; for (const x of sec) s = s.split(x).join('x'.repeat(x.length)); return s; };
    const info = d ? d.info.map(([k, v]) => [k, anon && /^(MAC|Seriale)$/.test(k) ? 'nascosto' : v]) : [];
    const hist = d && typeof Calib !== 'undefined' ? Calib.histFor(d).map(x => Object.assign({}, x, { dev: anon ? 'nascosto' : x.dev, fp: x.fp ? (anon ? 'presente' : x.fp) : null })) : [];
    return {
      tool: 'TotorTool', version: APP_VERSION, created: this.started.toISOString(), seconds: +((now() - this.t0) / 1000).toFixed(1), anonymized: anon, truncated: this.trunc,
      browser: navigator.userAgent, page: location.protocol === 'file:' ? 'file locale' : location.origin + location.pathname,
      device: d ? { name: d.name, model: d.model, family: d.family, connection: d.conn, hid: d.hid, vendorId: d.dev ? hx(d.dev.vendorId, 4) : null, productId: d.dev ? hx(d.dev.productId, 4) : null, genuine: d.genuine, caps: d.caps, info, lastCalibration: d.lastCal ? d.lastCal.state : null } : null,
      results: Results.list().map(r => ({ area: r.area, test: r.name, esito: r.v, valore: r.value, dettagli: r.detail })),
      calibrationHistory: hist,
      legend: { in: 'report in ingresso [ms, tipo, id, byte]', out: 'report in uscita', fset: 'feature report inviato', fget: 'feature report ricevuto (il primo byte è l’id)', gp: 'stato Gamepad API (assi e tasti)', err: 'errore', ui: 'passo dell’interfaccia o messaggio mostrato' },
      events: this.ev.map(e => e.length > 3 ? [e[0], e[1], e[2], mask(e[3]), mask(e[4])] : [e[0], e[1], e[2], mask(e[3])])
    };
  },
  init() {
    $('#diagStart').onclick = () => this.start();
    $('#diagStop').onclick = () => this.stop();
    $('#recChip').onclick = () => App.show('help');
    window.addEventListener('error', e => this.log('err', null, null, 'pagina: ' + (e.message || e.type)));
    window.addEventListener('unhandledrejection', e => this.log('err', null, null, 'promessa: ' + (e.reason && e.reason.message || e.reason)));
  }
};
document.addEventListener('DOMContentLoaded', () => Diag.init());
