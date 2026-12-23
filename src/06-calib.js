/* ============================ CALIBRAZIONE ============================ */
const FT_NAMES = ['LL', 'LT', 'RL', 'RT', 'LR', 'LB', 'RR', 'RB', 'LX', 'LY', 'RX', 'RY'];
const FT_DESC = { LL: 'sx ← sinistra', LT: 'sx ↑ alto', LR: 'sx → destra', LB: 'sx ↓ basso', RL: 'dx ← sinistra', RT: 'dx ↑ alto', RR: 'dx → destra', RB: 'dx ↓ basso', LX: 'sx centro X', LY: 'sx centro Y', RX: 'dx centro X', RY: 'dx centro Y' };

const Calib = {
  busy: false, dirty: false, waits: new Set(), ft: null, ftOrig: null, awaitReconnect: null,

  /* ---------- attese sugli input ---------- */
  wait(fn, timeout = 0) {
    return new Promise((res, rej) => {
      const w = { rej, off: null, tm: null };
      w.off = Sticks.listen(f => { let r; try { r = fn(f); } catch (e) { done(); rej(e); return; } if (r !== undefined) { done(); res(r); } });
      const done = () => { w.off(); clearTimeout(w.tm); this.waits.delete(w); };
      if (timeout) w.tm = setTimeout(() => { done(); rej(new Error('Tempo scaduto')); }, timeout);
      w.done = done; this.waits.add(w);
    });
  },
  cancelWaits() { for (const w of [...this.waits]) { w.done(); w.rej(new Error('annullato')); } },
  stable(slots, cond, ms = 350, tol = 0.025) {
    const buf = [];
    return this.wait(f => {
      if (!cond(f)) { buf.length = 0; return; }
      buf.push([f.t, ...slots.flatMap(s => [f[s].x, f[s].y])]);
      while (buf.length && f.t - buf[0][0] > ms) buf.shift();
      if (buf.length > 3 && f.t - buf[0][0] >= ms * 0.9) {
        for (let k = 1; k < buf[0].length; k++) { const col = buf.map(b => b[k]); if (Math.max(...col) - Math.min(...col) > tol) return; }
        return f;
      }
    });
  },
  avg(slot, axis, ms) {
    const v = []; let t0 = null;
    return this.wait(f => { if (t0 == null) t0 = f.t; v.push(f[slot][axis]); if (f.t - t0 >= ms) return mean(v); });
  },
  slots() { const d = App.drv; return d && d.caps.stick2 ? ['L', 'R'] : ['L']; },
  atRest(f) { return this.slots().every(s => Math.hypot(f[s].x, f[s].y) < 0.25); },

  /* ---------- procedure aperte nel controller ----------
     Tra il comando di inizio e quello di fine il controller sta registrando dati nuovi: se la procedura si
     interrompe lì, i valori restano incompleti. Si segna l'apertura (anche nel browser, così vale dopo un
     ricaricamento) e finché non si riavvia il controller non si può né calibrare né salvare. */
  openKey(d = App.drv) { return 'open.' + (this.devKey(d) || (d && d.model) || ''); },
  openStep() { return App.drv ? store.get(this.openKey(), null) : null; },
  async begin(name, fn) { store.set(this.openKey(), name); this.dirty = true; this.updDirty(); await fn(); },
  async end(fn) { await fn(); store.set(this.openKey(), null); this.updDirty(); },

  /* Avviso se gli stick non risultano mai al centro: succede quando la calibrazione nel controller è rovinata. */
  async waitRest(slots, ms, tol) {
    const tm = setTimeout(() => {
      const e = $('#calWiz'); if (!e || $('#stuckHint')) return;
      e.append(h('div', { class: 'note w', id: 'stuckHint', style: 'margin-top:12px', html: 'Gli stick non risultano al centro. Se non li stai toccando, la calibrazione salvata è rovinata' + (App.drv && App.drv.model === 'DS4' ? ': premi <b>Interrompi</b> e usa <b>Riparazione stick bloccati</b>.' : ' oppure il modulo è guasto: premi <b>Interrompi</b>.') }));
    }, 6000);
    try { return await this.stable(slots, f => this.atRest(f), ms, tol); } finally { clearTimeout(tm); const e = $('#stuckHint'); if (e) e.remove(); }
  },
  /* Attesa a tempo, interrompibile; tick riceve i secondi rimasti e il frame. */
  pause(sec, tick) { let t0 = null; return this.wait(f => { if (t0 == null) t0 = f.t; const left = sec - (f.t - t0) / 1000; if (tick) tick(left, f); if (left <= 0) return true; }); },

  /* ---------- controllo degli stick prima di salvare ----------
     Restituisce { ok, why }. Passa solo se a riposo sono centrati e, girandoli, danno anche valori intermedi
     fino al bordo in tutte le direzioni. */
  async stickCheck(slots) {
    this.wiz('<div class="big-instr">Controllo prima di salvare: lascia gli stick e non toccarli</div><p class="dim" id="skSt"></p>');
    let last = null, since = null, t0 = null, rested = false;
    await this.wait(f => {
      if (t0 == null) t0 = f.t; last = f;
      const c = slots.every(s => Math.hypot(f[s].x, f[s].y) < 0.15);
      if (!c) since = null; else if (since == null) since = f.t;
      if (since != null && f.t - t0 > 800 && f.t - since > 800) { rested = true; return true; }
      if (f.t - t0 > 8000) return true;
    });
    if (!rested) { const bad = slots.filter(s => Math.hypot(last[s].x, last[s].y) >= 0.15); return { ok: false, why: (bad.length ? bad : slots).map(s => Sticks.name(s)).join(' e ') + ': a riposo non è al centro' }; }
    const S = {}; slots.forEach(s => S[s] = { x: new Set(), y: new Set(), lo: [0, 0], hi: [0, 0] });
    const okS = s => { const q = S[s]; return q.x.size >= 30 && q.y.size >= 30 && Math.max(...q.lo) < -0.85 && Math.min(...q.hi) > 0.85; };
    this.wiz(`<div class="big-instr">Ora ruota ${slots.length > 1 ? 'entrambi gli stick' : 'lo stick'} lungo il bordo, con calma</div><div class="row" id="skSt"></div>`);
    t0 = null; let tt = 0;
    const done = await this.wait(f => {
      if (t0 == null) t0 = f.t;
      for (const s of slots) { const q = S[s], v = [f[s].x, f[s].y]; ['x', 'y'].forEach((a, i) => { if (Math.abs(v[i]) < 0.9) q[a].add(Math.round(v[i] * 128)); q.lo[i] = Math.min(q.lo[i], v[i]); q.hi[i] = Math.max(q.hi[i], v[i]); }); }
      if (f.t - tt > 200) { tt = f.t; const e = $('#skSt'); if (e) e.innerHTML = slots.map(s => `<span class="tag">${Sticks.name(s)}: ${okS(s) ? '✓ a posto' : 'continua…'}</span>`).join(''); }
      if (slots.every(okS)) return 'ok';
      if (f.t - t0 > 30000) return 'no';
    });
    if (done === 'ok') return { ok: true };
    return { ok: false, why: slots.filter(s => !okS(s)).map(s => Sticks.name(s) + (S[s].x.size < 30 || S[s].y.size < 30 ? ': mancano i valori intermedi' : ': non arriva al bordo in tutte le direzioni')).join('; ') };
  },

  setBusy(b) { this.busy = b; const op = !b && this.openStep(); $$('#calBody [data-calbtn]').forEach(x => x.disabled = b || (!!op && x.id !== 'calUndo')); const c = $('#calCancel'); if (c) c.style.display = b ? '' : 'none'; },
  wiz(html) { const e = $('#calWiz'); if (e) e.innerHTML = html; Diag.ui('calibrazione: ' + html.slice(0, 400)); },

  /* ---------- rendering ---------- */
  render() {
    const d = App.drv, body = $('#calBody'); body.innerHTML = '';
    if (!d) { $('#calSub').textContent = 'Collega un controller per vedere le opzioni di calibrazione.'; return; }
    if (d.caps.sonyCalib || d.caps.finetune) return this.renderSony(d, body);
    if (d.caps.swCalib) return this.renderSwitch(d, body);
    return this.renderGeneric(d, body);
  },
  liveCard() {
    return `<div class="card"><div class="hd"><h4>Analogici dal vivo</h4><div class="r"><button class="btn sm" onclick="App.tr.L.clearCirc();App.tr.R.clearCirc()">Azzera traccia</button></div></div>
      <div class="row" style="justify-content:space-around"><div class="stickwrap"><canvas id="cL" width="220" height="220"></canvas><span class="mono dim" id="cLt"></span></div>
      ${this.slots().length > 1 ? '<div class="stickwrap"><canvas id="cR" width="220" height="220"></canvas><span class="mono dim" id="cRt"></span></div>' : ''}</div></div>`;
  },
  draw() {
    const f = App.cur; if (!f) return;
    for (const s of this.slots()) { const cv = $('#c' + s); if (!cv) continue; App.drawStick(cv, App.tr[s], f[s], 1, { target: this.target != null ? this.target : null }); const t = $('#c' + s + 't'); if (t) t.textContent = App.axTxt(f[s]); }
    if (this.onDraw) this.onDraw(f);
  },
  precheck() {
    const items = [];
    for (const s of this.slots()) {
      const n = Sticks.name(s);
      for (const [id, lab] of [['snap', 'ritorno al centro'], ['smooth', 'punti morti']]) {
        const r = Results.map.get('st' + s + id);
        if (r && r.v === 'fail') items.push(`<b>${n}</b>: test “${lab}” fallito`);
      }
    }
    return items.length ? `<div class="note d"><b>Prima di calibrare:</b> ${items.join('; ')}. Calibrare un modulo guasto non lo ripara e può peggiorare il risultato: sostituisci il modulo.</div>` : `<div class="note">Consiglio: esegui prima i test <b>Ritorno al centro</b> e <b>Punti morti</b> nella pagina Analogici. Se falliscono, il modulo va sostituito, non calibrato.</div>`;
  },

  /* ================= SONY ================= */
  renderSony(d, body) {
    const ok = d.conn === 'USB' && d.genuine !== false && !d.edge;
    $('#calSub').innerHTML = 'Calibrazione scritta nel firmware del controller. Prima è <b>temporanea</b>: la provi, poi decidi se salvarla.';
    if (d.conn !== 'USB') { body.innerHTML = '<div class="note w">Collega il controller con il <b>cavo USB</b> e premi di nuovo Connetti: la calibrazione via Bluetooth non è possibile.</div>'; return; }
    if (d.genuine === false) { body.innerHTML = '<div class="note d">Il controller non risulta originale Sony: la calibrazione è disattivata per non rischiare di danneggiarlo.</div>'; return; }
    body.innerHTML = `
    ${this.lastCard(d)}<div class="sp"></div>
    ${d.edge ? '<div class="note w"><b>DualSense Edge</b>: la calibrazione viene salvata dentro i moduli stick. Perché resti dopo il riavvio serve il ponticello (jumper) che sblocca la scrittura sui moduli. Se dopo “Salva in modo permanente” e un riavvio torna la calibrazione di prima, controlla i collegamenti del ponticello.</div><div class="sp"></div>' : ''}
    <div id="calOpen"></div>
    ${this.precheck()}<div class="sp"></div>
    <div class="grid g2" style="align-items:start">
      <div class="card hl"><div class="hd"><h4>Stato memoria</h4><span id="calDirty"></span></div>
        <dl class="kv"><dt>NVS</dt><dd id="calNv">${esc(d.nv ? d.nv.txt : '—')}</dd></dl><div class="sp"></div>
        <div class="row"><button class="btn okb" data-calbtn id="calSave">Salva in modo permanente</button><button class="btn danger" data-calbtn id="calUndo">Annulla (riavvia controller)</button></div>
        <p class="dim" style="font-size:12px;margin-bottom:0">“Annulla” riavvia il controller: le modifiche non salvate si perdono. Se TotorTool non si ricollega da solo, premi “Connetti”.</p>
      </div>
      ${this.liveCard()}
    </div>
    <div class="sp"></div>
    <div class="card hl" id="calWizCard"><div class="hd"><h4>Procedura</h4><div class="r"><button class="btn sm danger" id="calCancel" style="display:none">Interrompi</button></div></div><div id="calWiz" class="muted">Scegli una calibrazione qui sotto.</div></div>
    <div class="sp"></div>
    <div class="grid g3">
      <div class="card"><h4>1 · Centro</h4><p class="muted">Ricentra gli analogici. Rilasci gli stick in 4 direzioni e il campione viene preso <b>solo quando lo stick è fermo</b> (niente click sbagliati). Alla fine misura subito il risultato.</p><button class="btn pri" data-calbtn id="calCenter">Avvia centro</button></div>
      <div class="card"><h4>2 · Range (bordo)</h4><p class="muted">Insegna al controller fin dove arriva lo stick. TotorTool controlla che tu abbia coperto <b>tutto il bordo</b> in entrambi i versi prima di scrivere, poi misura la circolarità.</p><button class="btn pri" data-calbtn id="calRange">Avvia range</button></div>
      ${this.targetCard(d)}
      ${this.resetCard(d)}
      ${d.caps.finetune ? `<div class="card"><h4>Fine-tuning manuale e automatico</h4><p class="muted">DualSense ed Edge: regola i 12 parametri interni con ricerca automatica, centro con precisione sotto il singolo step e bordo uguale in tutte e 4 le direzioni.</p><button class="btn pri" data-calbtn id="calFtOpen">Apri fine-tuning</button></div>` : ''}
      ${d.model === 'DS4' ? `<div class="card" id="cardRepair"><h4>Riparazione stick bloccati</h4><p class="muted">Se gli stick restano fermi in un angolo o saltano da un estremo all’altro, la calibrazione salvata è rovinata. Questa procedura riscrive centro e bordo da zero e poi controlla il risultato. Resta temporanea finché non salvi.</p><button class="btn pri" data-calbtn id="calRepair">Avvia riparazione</button></div>
      <div class="card" id="cardTrig"><h4>Grilletti L2/R2 <span class="tag">sospesa</span></h4><p class="muted">La calibrazione dei grilletti del DualShock 4 è disattivata: su un controller vero gli stick si sono bloccati subito dopo averla usata e salvata. Tornerà quando avremo capito la causa. Il test dei grilletti funziona normalmente.</p></div>` : ''}
    </div>
    <div class="sp"></div><div id="ftBox"></div>`;
    $('#calSave').onclick = () => this.save();
    $('#calUndo').onclick = () => this.undo();
    $('#calCenter').onclick = () => this.runSafe(() => this.sonyCenter());
    $('#calRange').onclick = () => this.runSafe(() => this.sonyRange());
    if ($('#calFtOpen')) $('#calFtOpen').onclick = () => this.runSafe(() => this.ftOpen());
    if ($('#calRepair')) $('#calRepair').onclick = () => this.runSafe(() => this.ds4Repair());
    const tgt = () => +$('#calTarget').value;
    if ($('#tgtGuided')) $('#tgtGuided').onclick = () => this.runSafe(() => this.sonyRangeTarget(tgt()));
    if ($('#tgtAuto')) $('#tgtAuto').onclick = () => this.runSafe(() => this.ftTargetAuto(tgt()));
    if ($('#calReset')) $('#calReset').onclick = () => this.runSafe(() => this.sonyReset());
    $('#calCancel').onclick = () => { this.cancelWaits(); };
    this.bindHist();
    this.setBusy(this.busy); this.updDirty();
  },
  updDirty() {
    const op = this.openStep(), ob = $('#calOpen');
    if (ob) ob.innerHTML = op && !this.busy ? `<div class="note d"><b>La procedura “${esc(op)}” è rimasta a metà.</b> I valori nel controller sono incompleti: calibrazione e salvataggio sono bloccati. Premi <b>Annulla (riavvia controller)</b> qui sotto: torna tutto a prima.</div><div class="sp"></div>` : '';
    const e = $('#calDirty'); if (e) e.innerHTML = this.dirty ? verdictEl('warn', 'modifiche NON salvate') : verdictEl('ok', 'nessuna modifica in sospeso'); const n = $('#calNv'); if (n && App.drv && App.drv.nv) n.textContent = App.drv.nv.txt;
  },
  /* ---------- registro calibrazioni (il controller non memorizza date: le registra TotorTool) ---------- */
  devKey(d) { return d && (d.mac || d.serial) || null; },
  hist(op, res, extra = {}) { const d = App.drv; const h0 = store.get('hist', []) || []; h0.push(Object.assign({ t: Date.now(), dev: this.devKey(d) || d.name, model: d.model, name: d.name, op, res }, extra)); store.set('hist', h0.slice(-400)); },
  histFor(d) { const k = this.devKey(d) || d.name; return (store.get('hist', []) || []).filter(x => x.dev === k); },
  lastSaved(d) { const l = this.histFor(d).filter(x => x.kind === 'save'); return l[l.length - 1] || null; },
  pendingOps(d) { // operazioni fatte dopo l'ultimo salvataggio o annullamento
    const l = this.histFor(d); let i = l.length - 1; const ops = [];
    for (; i >= 0; i--) { const x = l[i]; if (x.kind === 'save' || /^Annullato/.test(x.op)) break; ops.unshift(x.op); }
    return ops;
  },
  async fingerprint(d) { // impronta dei valori di calibrazione leggibili dal controller
    try {
      if (d.caps.finetune && d.conn === 'USB') { const v = await d.readFinetune(); return v ? 'ft:' + v.join(',') : null; }
      if (d.caps.swCalib && d.userRaw) return 'sw:' + d.userRaw.map(b => hx(b)).join('');
    } catch (e) { }
    return null;
  },
  fmtDate(t, short) { const d = new Date(t); return short ? d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }); },
  async checkOnConnect(d) {
    if (!d.hid || !(d.caps.sonyCalib || d.caps.finetune || d.caps.swCalib || d.caps.trigCalib)) { d.lastCal = null; return; }
    const rec = this.lastSaved(d), fp = await this.fingerprint(d);
    let state, txt;
    if (rec) {
      if (rec.fp && fp) state = rec.fp === fp ? 'ok' : 'changed'; else state = 'unverified';
      txt = this.fmtDate(rec.t, true) + (state === 'ok' ? ' · verificata' : state === 'changed' ? ' · poi modificata' : '');
    } else if (d.caps.swCalib) {
      const user = d.user && (d.user.L || d.user.R); state = user ? 'unknown' : 'factory';
      txt = user ? 'utente, data sconosciuta' : 'di fabbrica';
    } else { state = 'none'; txt = this.devKey(d) ? 'nessuna registrata' : 'non disponibile (serve USB)'; }
    if (fp && fp.startsWith('ft:') && this.devKey(d) && !store.get('ftorig.' + this.devKey(d))) store.set('ftorig.' + this.devKey(d), { t: Date.now(), vals: fp.slice(3).split(',').map(Number) });
    d.lastCal = { rec, fp, state };
    d.info = d.info.filter(r => r[0] !== 'Ultima calibrazione'); d.info.push(['Ultima calibrazione', txt]);
  },
  lastCard(d) {
    const L = d.lastCal || { state: 'none' }, r = L.rec;
    const st = { ok: verdictEl('ok', 'valori verificati'), changed: verdictEl('warn', 'modificata dopo questa data'), unverified: verdictEl('info', 'non verificabile su questo modello'), unknown: verdictEl('info', 'data sconosciuta'), factory: verdictEl('ok', 'calibrazione di fabbrica'), none: verdictEl('none', 'nessuna registrata') }[L.state] || '';
    const expl = {
      ok: 'I valori di calibrazione letti ora dal controller sono identici a quelli salvati in quella data.',
      changed: 'I valori nel controller sono diversi da quelli registrati: dopo questa data è stato ricalibrato con un altro programma, un altro PC o la console.',
      unverified: 'Il DualShock 4 non permette di rileggere i valori di calibrazione: la data è quella dell’ultimo salvataggio fatto con TotorTool.',
      unknown: 'Nel controller c’è una calibrazione utente, ma non è stata fatta con TotorTool su questo browser, quindi la data non si può sapere.',
      factory: 'Il controller usa ancora la calibrazione di fabbrica.',
      none: 'Nessuna calibrazione salvata con TotorTool su questo browser. Il controller non memorizza la data delle calibrazioni: TotorTool la registra da qui in avanti.'
    }[L.state] || '';
    const all = this.histFor(d).slice().reverse();
    return `<div class="card hl"><div class="hd"><h4>Ultima calibrazione</h4>${st}<div class="r"><button class="btn sm" id="histExp">Esporta storico</button><button class="btn sm" id="histImp">Importa storico…</button></div></div>
      ${r ? `<div class="row" style="align-items:flex-start;gap:20px"><div class="lcdbox big" style="min-width:230px">${lcdVal(new Date(r.t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }).replace('/', '.'))}<span class="u">${new Date(r.t).getFullYear()}</span></div>
        <div style="flex:1;min-width:240px"><b style="font-size:18px">${esc(this.fmtDate(r.t))}</b><div class="muted">${esc(r.op)}${r.ops && r.ops.length ? ': ' + esc(r.ops.join(', ')) : ''}</div>${r.res ? `<div class="dim" style="font-size:14px">${esc(r.res)}</div>` : ''}</div></div><div class="sp"></div>` : ''}
      <p class="muted" style="margin:0">${expl}</p>
      ${all.length ? `<details style="margin-top:12px"><summary>Storico completo (${all.length})</summary><table><thead><tr><th>Data</th><th>Operazione</th><th>Dettagli</th></tr></thead><tbody>${all.map(x => `<tr><td class="mono">${esc(this.fmtDate(x.t, true))}</td><td>${x.kind === 'save' ? '<b>' + esc(x.op) + '</b>' : esc(x.op)}</td><td class="dim">${esc(x.res || '')}</td></tr>`).join('')}</tbody></table></details>` : ''}
    </div>`;
  },
  bindHist() {
    const e = $('#histExp'), i = $('#histImp'); if (!e) return;
    e.onclick = () => download('totortool-storico-calibrazioni.json', JSON.stringify({ tool: 'TotorTool', exported: new Date().toISOString(), hist: store.get('hist', []) || [] }, null, 1), 'application/json');
    i.onclick = () => { const f = h('input', { type: 'file', accept: '.json' }); f.onchange = async () => {
      try {
        const j = JSON.parse(await f.files[0].text()); const inc = Array.isArray(j) ? j : j.hist; if (!Array.isArray(inc)) throw new Error('file non valido');
        const cur = store.get('hist', []) || [], seen = new Set(cur.map(x => x.t + '|' + x.dev)); let n = 0;
        for (const x of inc) if (x && x.t && x.dev && !seen.has(x.t + '|' + x.dev)) { cur.push(x); n++; }
        cur.sort((a, b) => a.t - b.t); store.set('hist', cur.slice(-400));
        if (App.drv) { await this.checkOnConnect(App.drv); App.renderDevice(); this.render(); }
        toast(`Storico importato: ${n} nuove voci.`, 'ok');
      } catch (err) { toast('Importazione non riuscita: ' + esc(err.message), 'fail'); }
    }; f.click(); };
  },
  async recordSave(op, res) {
    const d = App.drv; const ops = this.pendingOps(d); const fp = await this.fingerprint(d);
    this.hist(op, res, { kind: 'save', ops, fp });
    await this.checkOnConnect(d); App.renderDevice();
  },
  async runSafe(fn) {
    if (this.busy) return; this.setBusy(true); this.target = null;
    try { await fn(); }
    catch (e) { if (e.message === 'annullato') this.wiz('<span class="warn">Procedura interrotta.</span> ' + (this.openStep() ? 'È rimasta a metà: premi “Annulla (riavvia controller)” prima di continuare.' : this.dirty ? 'Ci sono modifiche temporanee: salvale o premi “Annulla (riavvia)”.' : '')); else { console.error(e); this.wiz('<span class="fail">Errore: ' + esc(e.message) + '</span><p class="dim">Se si ripete, registra un log diagnostico dalla pagina Aiuto e mandalo a chi sviluppa TotorTool.</p>'); toast('Errore: ' + esc(e.message), 'fail', 8000); } }
    finally { this.setBusy(false); this.target = null; this.onDraw = null; this.updDirty(); }
  },
  async save() {
    const d = App.drv; if (!d || this.busy) return;
    const op = this.openStep();
    if (op) { toast('La procedura “' + esc(op) + '” è rimasta a metà: riavvia il controller prima di salvare.', 'fail', 8000); return; }
    const stop = why => { this.wiz(`<div class="note d"><b>Non ho salvato niente.</b> ${why}</div>`); };
    let saved = false;
    this.setBusy(true);
    try {
      const c = await this.stickCheck(this.slots());
      if (!c.ok) { stop(`Gli stick non sono a posto (${esc(c.why)}). ${this.dirty ? 'Premi <b>Annulla (riavvia controller)</b> per tornare alla calibrazione di prima.' : ''} ${d.model === 'DS4' ? 'Se restano bloccati usa <b>Riparazione stick bloccati</b>.' : 'Se il difetto resta, ripeti la calibrazione o usa il reset.'}`); return; }
      this.wiz('<div class="big-instr">' + (d.edge ? 'Scrittura nei moduli stick…' : 'Salvataggio…') + '</div>' + (d.edge ? '<div class="sp"></div><div class="prog"><i id="edgeP"></i></div>' : ''));
      await d.savePermanent(v => { const e = $('#edgeP'); if (e) e.style.width = v + '%'; });
      saved = true; this.dirty = false; await this.recordSave('Calibrazione salvata', (d.edge ? 'scritta nei moduli stick, ' : '') + 'stick controllati');
      toast('Calibrazione <b>salvata in modo permanente</b>.', 'ok', 6000); if (d.nv && d.nv.locked === false) toast('Attenzione: la memoria risulta ancora sbloccata.', 'warn');
    } catch (e) {
      if (e.message === 'annullato') stop('Controllo interrotto.'); else { console.error(e); toast('Salvataggio fallito: ' + esc(e.message), 'fail', 8000); if (!saved) this.wiz('<span class="fail">Salvataggio fallito: ' + esc(e.message) + '</span>'); }
    } finally {
      this.setBusy(false); this.updDirty();
      if (App.drv === d) { const i = d.info.findIndex(r => r[0] === 'Memoria (NVS)'); if (i >= 0 && d.nv) d.info[i][1] = d.nv.txt; App.renderDevice(); if (saved) this.render(); }
    }
  },
  async undo() {
    const d = App.drv; if (!d) return;
    if (!confirm('Riavviare il controller? Le modifiche non salvate verranno perse.')) return;
    this.awaitReconnect = { v: d.dev.vendorId, p: d.dev.productId, until: Date.now() + 20000 };
    this.dirty = false; this.hist('Annullato (riavvio)', ''); store.set(this.openKey(d), null);
    await d.reboot(); toast('Riavvio del controller… se non si ricollega da solo premi “Connetti PlayStation / Nintendo”.', 'info', 8000);
  },
  async autoReconnect(dev) {
    const a = this.awaitReconnect; if (!a || Date.now() > a.until || dev.vendorId !== a.v || dev.productId !== a.p) return;
    this.awaitReconnect = null; await sleep(800);
    try { const drv = makeHidDriver(dev); await drv.init(); await App.attach(drv, true); App.show('calib'); toast('Ricollegato: calibrazione temporanea annullata.', 'ok'); } catch (e) { toast('Ricollega il controller con “Connetti”.', 'warn'); }
  },

  async sonyCenter() {
    const d = App.drv, slots = this.slots();
    const before = await this.quickRest(slots, 'Prima misura: non toccare gli stick…');
    this.wiz(`<div class="big-instr">Avvio calibrazione centro…</div>`);
    await this.begin('centro', () => d.centerBegin());
    const diag = [[225, 'in alto a sinistra', '↖'], [315, 'in alto a destra', '↗'], [135, 'in basso a sinistra', '↙'], [45, 'in basso a destra', '↘']];
    for (let i = 0; i < diag.length; i++) {
      const [deg, name, ar] = diag[i];
      this.target = deg;
      this.wiz(`<div class="steps">${diag.map((x, k) => `<span class="${k < i ? 'done' : k === i ? 'act' : ''}">${x[2]}</span>`).join('')}</div><div class="big-instr"><div class="arrow">${ar}</div>Spingi ${slots.length > 1 ? 'entrambi gli stick' : 'lo stick'} <b>${name}</b> fino in fondo e lascia andare</div><p class="dim" id="cwSt">in attesa…</p>`);
      await this.wait(f => slots.every(s => Math.hypot(f[s].x, f[s].y) > 0.7 && angDiff(angDeg(f[s].x, f[s].y), deg) < 40) ? true : undefined);
      this.target = null; const st = $('#cwSt'); if (st) st.textContent = 'rilascia e non toccare…';
      await this.stable(slots, f => this.atRest(f), 450, 0.02);
      if (st) st.textContent = 'campionamento…';
      await d.centerSample();
    }
    this.wiz('<div class="big-instr">Scrittura calibrazione…</div>');
    await sleep(300); await this.end(() => d.centerEnd());
    const after = await this.quickRest(slots, 'Verifica: non toccare gli stick…');
    const rows = slots.map(s => `<tr><td>${Sticks.name(s)}</td><td class="mono">${before[s] ? pct(before[s].off) : '—'}</td><td class="mono">${after[s] ? pct(after[s].off) : '—'}</td><td>${after[s] ? verdictEl(after[s].v) : ''}</td></tr>`).join('');
    const bad = slots.some(s => after[s] && after[s].off > 0.035);
    this.wiz(`<h4>Calibrazione centro completata (temporanea)</h4><table><thead><tr><th>Stick</th><th>Spostamento prima</th><th>Dopo</th><th></th></tr></thead><tbody>${rows}</tbody></table><div class="sp"></div>
      <div class="note ${bad ? 'w' : 'g'}">${bad ? 'Il centro è ancora spostato: ripeti la calibrazione. Se il risultato cambia ogni volta, la molla o il potenziometro sono usurati.' + (d.caps.finetune ? ' Sul DualSense puoi usare il <b>fine-tuning automatico</b> per il centro.' : '') : 'Centro preciso. Ora fai il <b>range</b> oppure premi <b>Salva in modo permanente</b>.'}</div>`);
    this.hist('Centro', slots.map(s => Sticks.name(s) + ' ' + (before[s] ? pct(before[s].off) : '?') + '→' + (after[s] ? pct(after[s].off) : '?')).join(', '));
    for (const s of slots) if (after[s]) { App.rest[s] = after[s]; Results.set('st' + s + 'rest', Sticks.name(s), 'Drift a riposo', after[s].v, 'offset ' + pct(after[s].off), 'misurato dopo la calibrazione'); }
  },
  async quickRest(slots, msg) {
    this.wiz(`<div class="big-instr">${msg}</div>`);
    await this.waitRest(slots, 400, 0.03);
    const S = {}; slots.forEach(s => S[s] = []); let t0 = null;
    await this.wait(f => { if (t0 == null) t0 = f.t; slots.forEach(s => S[s].push([f.t, f[s].x, f[s].y])); if (f.t - t0 > 2000) return true; });
    const out = {}; slots.forEach(s => out[s] = restAnalyze(S[s], Sticks.lsb())); return out;
  },
  async measureCirc(slots, title) {
    slots.forEach(s => App.tr[s].clearCirc());
    this.wiz(`<div class="big-instr">${title}: ruota ${slots.length > 1 ? 'entrambi gli stick' : 'lo stick'} al bordo, 2 giri per verso</div><div class="sp"></div><div id="mcSt" class="row"></div><div class="sp"></div><button class="btn sm" id="mcEnd">Termina</button>`);
    let forced = false; $('#mcEnd').onclick = () => forced = true; let tt = 0;
    await this.wait(f => {
      if (f.t - tt < 200) return; tt = f.t;
      let ok = true; const e = $('#mcSt');
      const txt = slots.map(s => { const tr = App.tr[s], st = tr.circStats(); if (!(st.cov >= 0.96 && tr.rotCW >= 650 && tr.rotCCW >= 650)) ok = false; return `<span class="tag">${Sticks.name(s)}: ${pct(st.cov, 0)} · ↻${(tr.rotCW / 360).toFixed(1)} ↺${(tr.rotCCW / 360).toFixed(1)}</span>`; }).join('');
      if (e) e.innerHTML = txt;
      if (ok || forced) return true;
    });
    const out = {}; slots.forEach(s => { out[s] = App.tr[s].circStats(); out[s].circ = Float32Array.from(App.tr[s].circ); }); return out;
  },
  async sonyRange() {
    const d = App.drv, slots = this.slots();
    App.lastCirc = App.lastCirc || {};
    const before = {}; slots.forEach(s => before[s] = App.lastCirc[s] || null);
    this.wiz(`<div class="big-instr">Rilascia gli stick</div>`);
    await this.waitRest(slots, 300, 0.04);
    await this.begin('range', () => d.rangeBegin());
    const N = 72, cov = {}, rot = {}, last = {};
    slots.forEach(s => { cov[s] = new Uint8Array(N); rot[s] = { cw: 0, ccw: 0 }; last[s] = null; });
    const t0 = now();
    this.wiz(`<div class="big-instr">Ruota ${slots.length > 1 ? 'entrambi gli stick' : 'lo stick'} <u>al bordo</u> con movimento lento e regolare: almeno 3 giri in senso orario e 3 antiorario</div><div class="sp"></div>
      <div class="row" id="rgSt"></div><div class="sp"></div><div class="row"><button class="btn pri" id="rgEnd" disabled>Termina e scrivi</button><button class="btn sm" id="rgForce">Termina comunque</button></div>
      <p class="dim" style="font-size:12px">Non spingere più forte del normale: il controller memorizza il punto più esterno raggiunto. Gli anelli nel grafico mostrano le zone già coperte.</p>`);
    let end = false;
    $('#rgEnd').onclick = () => end = true; $('#rgForce').onclick = () => { if (confirm('Il bordo non è coperto del tutto: il risultato potrebbe essere irregolare. Scrivere comunque?')) end = true; };
    this.onDraw = () => {
      for (const s of slots) {
        const cv = $('#c' + s); if (!cv) continue; const ctx = cv.getContext('2d'), c = cv.width / 2, R = c - 4;
        for (let i = 0; i < N; i++) { ctx.strokeStyle = cov[s][i] ? PAL.ok : 'rgba(255,90,78,.35)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(c, c, R, i / N * 2 * Math.PI, (i + 0.9) / N * 2 * Math.PI); ctx.stroke(); }
        ctx.lineWidth = 1;
      }
    };
    let tt = 0;
    await this.wait(f => {
      for (const s of slots) {
        const p = f[s], r = Math.hypot(p.x, p.y);
        if (r > 0.6) {
          const a = angDeg(p.x, p.y); cov[s][Math.floor(a / 360 * N) % N] = 1;
          if (last[s] != null) { let dd = a - last[s]; if (dd > 180) dd -= 360; if (dd < -180) dd += 360; if (Math.abs(dd) < 60) { if (dd > 0) rot[s].cw += dd; else rot[s].ccw -= dd; } }
          last[s] = a;
        } else last[s] = null;
      }
      if (f.t - tt > 200) {
        tt = f.t; let ok = f.t - t0 > 8000;
        const html = slots.map(s => { const c = cov[s].reduce((a, b) => a + b, 0) / N; if (c < 1 || rot[s].cw < 990 || rot[s].ccw < 990) ok = false; return `<span class="tag">${Sticks.name(s)}: bordo ${pct(c, 0)} · ↻ ${(rot[s].cw / 360).toFixed(1)} · ${(rot[s].ccw / 360).toFixed(1)}</span>`; }).join('');
        const e = $('#rgSt'); if (e) e.innerHTML = html; const b = $('#rgEnd'); if (b) b.disabled = !ok;
      }
      if (end) return true;
    });
    this.onDraw = null;
    this.wiz('<div class="big-instr">Rilascia gli stick: scrittura…</div>');
    await this.waitRest(slots, 300, 0.05);
    await this.end(() => d.rangeEnd());
    const after = await this.measureCirc(slots, 'Verifica');
    App.lastCirc = App.lastCirc || {};
    const rows = slots.map(s => { const a = after[s], b = before[s]; App.lastCirc[s] = a; const minD = a.dirs ? a.dirs.reduce((x, y) => y.r < x.r ? y : x) : null; return `<tr><td>${Sticks.name(s)}</td><td class="mono">${b && b.rms != null ? pct(b.rms) : '—'}</td><td class="mono">${a.rms != null ? pct(a.rms) : '—'}</td><td class="mono">${minD ? minD.ar + ' ' + pct(minD.r, 0) : '—'}</td></tr>`; }).join('');
    const weak = slots.some(s => after[s].dirs && Math.min(...after[s].dirs.map(x => x.r)) < 0.97);
    this.wiz(`<h4>Range completato (temporaneo)</h4><table><thead><tr><th>Stick</th><th>Circolarità prima</th><th>Dopo</th><th>Direzione più corta</th></tr></thead><tbody>${rows}</tbody></table><div class="sp"></div>
      <div class="note ${weak ? 'w' : 'g'}">${weak ? 'In almeno una direzione lo stick non arriva al 100%. Ripeti il range ruotando con più regolarità' + (d.caps.finetune ? ', oppure usa il <b>fine-tuning automatico</b>.' : '.') : 'Bordo completo in tutte le direzioni. Se ti va bene, premi <b>Salva in modo permanente</b>.'}</div>`);
    this.hist('Range', slots.map(s => Sticks.name(s) + ' circolarità ' + (after[s].rms != null ? pct(after[s].rms) : '?')).join(', '));
  },

  /* ---- circolarità obiettivo (Sony) ---- */
  targetCard(d) {
    return `<div class="card"><h4>Circolarità su misura</h4>
      <p class="muted">Calibra il bordo per ottenere l’errore medio di circolarità che vuoi. I controller Sony nuovi escono intorno al 7–9%: il bordo sfora un po’ il 100%, così in diagonale si arriva sempre al massimo.</p>
      <div class="row"><span>Obiettivo</span><select id="calTarget"><option value="0.08" selected>7–9% (stile Sony, consigliato)</option><option value="0.06">6%</option><option value="0.10">10%</option><option value="0.12">12%</option><option value="0.03">3% (cerchio quasi perfetto)</option></select></div><div class="sp"></div>
      <div class="row">${d.caps.finetune ? '<button class="btn pri" data-calbtn id="tgtAuto">Automatica</button>' : ''}<button class="btn ${d.caps.finetune ? '' : 'pri'}" data-calbtn id="tgtGuided">Guidata (anello)</button></div>
      <p class="dim" style="font-size:14px;margin-bottom:0">${d.caps.finetune ? 'Automatica: misura la forma dello stick e regola da sola i parametri interni. ' : ''}Guidata: fai il range ruotando dentro un anello disegnato sullo schermo.</p></div>`;
  },
  ring(slots, rho, cov, N) {
    this.onDraw = () => {
      for (const s of slots) {
        const cv = $('#c' + s); if (!cv) continue; const ctx = cv.getContext('2d'), c = cv.width / 2, R = c - 16, r = rho[s] * R;
        ctx.lineWidth = 0.06 * R; ctx.strokeStyle = `rgba(${PAL.accRgb},.22)`; ctx.beginPath(); ctx.arc(c, c, r, 0, 7); ctx.stroke();
        ctx.lineWidth = 4; for (let i = 0; i < N; i++) if (cov[s][i]) { ctx.strokeStyle = PAL.ok; ctx.beginPath(); ctx.arc(c, c, r, i / N * 2 * Math.PI, (i + 0.85) / N * 2 * Math.PI); ctx.stroke(); }
        ctx.lineWidth = 1;
      }
    };
  },
  resultTable(slots, before, after, target) {
    return `<table><thead><tr><th>Stick</th><th>Prima</th><th>Dopo</th><th>Obiettivo</th><th></th></tr></thead><tbody>${slots.map(s => { const a = after[s].rms; const ok = a != null && Math.abs(a - target) <= 0.012;
      return `<tr><td>${Sticks.name(s)}</td><td class="mono">${before[s].rms != null ? pct(before[s].rms) : '—'}</td><td class="mono">${a != null ? pct(a) : '—'}</td><td class="mono">${pct(target, 0)}</td><td>${verdictEl(ok ? 'ok' : 'warn', ok ? 'centrato' : 'da ripetere')}</td></tr>`; }).join('')}</tbody></table>`;
  },
  async sonyRangeTarget(target) {
    const d = App.drv, slots = this.slots();
    const before = await this.measureCirc(slots, 'Misura della forma attuale');
    const rho = {}, info = [];
    for (const s of slots) {
      const r = rhoForTarget(before[s].circ, target); if (!r) throw new Error('Misura insufficiente: ruota lo stick al bordo.');
      rho[s] = clamp(r.rho, 0.7, 1.0); info.push(`${Sticks.name(s)}: anello al ${pct(rho[s], 0)}`);
      if (r.min > target + 0.01) toast(`${Sticks.name(s)}: la forma attuale ha già un errore minimo di ${pct(r.min)}, l’obiettivo potrebbe non essere raggiungibile.`, 'warn', 7000);
    }
    this.wiz('<div class="big-instr">Rilascia gli stick</div>');
    await this.waitRest(slots, 300, 0.04);
    await this.begin('range', () => d.rangeBegin());
    const N = 72, cov = {}, rot = {}, last = {}, over = {}; const tol = 0.035;
    slots.forEach(s => { cov[s] = new Uint8Array(N); rot[s] = { cw: 0, ccw: 0 }; last[s] = null; over[s] = 0; });
    this._rho = rho; this.ring(slots, rho, cov, N);
    this.wiz(`<div class="big-instr">Ruota ${slots.length > 1 ? 'entrambi gli stick' : 'lo stick'} tenendo il pallino <u>dentro l’anello colorato</u>, senza mai andare più fuori</div>
      <p class="muted" style="text-align:center">${info.join(' · ')} · 3 giri per verso, lentamente. Il controller memorizza il punto più esterno: se esci dall’anello quella direzione viene “accorciata”.</p>
      <div class="row" id="rgSt"></div><div class="sp"></div><div class="row"><button class="btn pri" id="rgEnd" disabled>Termina e scrivi</button><button class="btn sm" id="rgForce">Termina comunque</button></div>`);
    let end = false, tt = 0; const t0 = now();
    $('#rgEnd').onclick = () => end = true; $('#rgForce').onclick = () => end = true;
    await this.wait(f => {
      for (const s of slots) {
        const p = f[s], r = Math.hypot(p.x, p.y);
        if (r > rho[s] + 0.06) over[s]++;
        if (Math.abs(r - rho[s]) <= tol) {
          const a = angDeg(p.x, p.y); cov[s][Math.floor(a / 360 * N) % N] = 1;
          if (last[s] != null) { let dd = a - last[s]; if (dd > 180) dd -= 360; if (dd < -180) dd += 360; if (Math.abs(dd) < 60) { if (dd > 0) rot[s].cw += dd; else rot[s].ccw -= dd; } }
          last[s] = a;
        } else if (r < rho[s] - 0.15) last[s] = null;
      }
      if (f.t - tt > 200) {
        tt = f.t; let ok = f.t - t0 > 8000;
        const html = slots.map(s => { const c = cov[s].reduce((a, b) => a + b, 0) / N; if (c < 0.97 || rot[s].cw < 900 || rot[s].ccw < 900) ok = false;
          return `<span class="tag">${Sticks.name(s)}: anello ${pct(c, 0)} · ↻ ${(rot[s].cw / 360).toFixed(1)} · ↺ ${(rot[s].ccw / 360).toFixed(1)}${over[s] > 20 ? ' · <span class="warn">uscito dall’anello</span>' : ''}</span>`; }).join('');
        const e = $('#rgSt'); if (e) e.innerHTML = html; const b = $('#rgEnd'); if (b) b.disabled = !ok;
      }
      if (end) return true;
    });
    this.onDraw = null;
    this.wiz('<div class="big-instr">Rilascia gli stick: scrittura…</div>');
    await this.waitRest(slots, 300, 0.05);
    await this.end(() => d.rangeEnd());
    const after = await this.measureCirc(slots, 'Verifica');
    App.lastCirc = App.lastCirc || {}; slots.forEach(s => App.lastCirc[s] = after[s]);
    const okAll = slots.every(s => after[s].rms != null && Math.abs(after[s].rms - target) <= 0.012);
    this.wiz(`<h4>Range con circolarità obiettivo (temporaneo)</h4>${this.resultTable(slots, before, after, target)}<div class="sp"></div>
      <div class="note ${okAll ? 'g' : 'w'}">${okAll ? 'Obiettivo raggiunto. Se ti va bene premi <b>Salva in modo permanente</b>.' : 'Non ancora nell’intervallo: ripeti, TotorTool ricalcola l’anello partendo dal risultato attuale.'}</div><div class="sp"></div>
      <button class="btn" id="tgtAgain">Ripeti con correzione</button>`);
    $('#tgtAgain').onclick = () => this.runSafe(() => this.sonyRangeTarget(target));
    this.hist('Range con circolarità obiettivo ' + pct(target, 0), slots.map(s => Sticks.name(s) + ' ' + (after[s].rms != null ? pct(after[s].rms) : '?')).join(', '));
  },
  applyRho(s, rho) {
    const i = n => FT_NAMES.indexOf(s + n), cx = this.ft[i('X')], cy = this.ft[i('Y')];
    this.ft[i('L')] = cx - (cx - this.ft[i('L')]) * rho; this.ft[i('R')] = cx + (this.ft[i('R')] - cx) * rho;
    this.ft[i('T')] = cy - (cy - this.ft[i('T')]) * rho; this.ft[i('B')] = cy + (this.ft[i('B')] - cy) * rho;
    this.ft = this.ft.map(v => clamp(Math.round(v), 0, 65535));
  },
  async ftTargetAuto(target) {
    const d = App.drv, slots = this.slots();
    await this.ftPrep();
    const first = await this.measureCirc(slots, 'Misura della forma attuale');
    let prof = first;
    for (let it = 0; it < 3; it++) {
      for (const s of slots) { const r = rhoForTarget(prof[s].circ, target); if (!r) throw new Error('Misura insufficiente: ruota lo stick al bordo.'); this.applyRho(s, clamp(r.rho, 0.6, 1.4)); }
      await d.writeFinetune(this.ft); this.dirty = true; this.updDirty(); await sleep(150);
      prof = await this.measureCirc(slots, it ? `Controllo ${it + 1}` : 'Controllo');
      if (slots.every(s => prof[s].rms != null && Math.abs(prof[s].rms - target) <= 0.008)) break;
    }
    App.lastCirc = App.lastCirc || {}; slots.forEach(s => App.lastCirc[s] = prof[s]);
    this.renderFt();
    this.wiz(`<h4>Circolarità regolata (temporanea)</h4>${this.resultTable(slots, first, prof, target)}<div class="sp"></div><div class="note g">Se il risultato ti convince premi <b>Salva in modo permanente</b>. “Ripristina valori iniziali” nel fine-tuning annulla.</div>`);
    this.hist('Circolarità automatica obiettivo ' + pct(target, 0), slots.map(s => Sticks.name(s) + ' ' + (prof[s].rms != null ? pct(prof[s].rms) : '?')).join(', '));
  },
  /* ---- reset ---- */
  resetCard(d) {
    if (d.caps.finetune) {
      const o = this.devKey(d) && store.get('ftorig.' + this.devKey(d));
      return `<div class="card"><h4>Reset calibrazione</h4><p class="muted">Il ${d.edge ? 'DualSense Edge' : 'DualSense'} non ha un comando di ripristino di fabbrica. TotorTool ha copiato i valori interni la prima volta che hai collegato questo controller${o ? ` (<b>${esc(this.fmtDate(o.t, true))}</b>)` : ''}: il reset li riscrive e li salva.</p>
        <button class="btn danger" data-calbtn id="calReset" ${o ? '' : 'disabled'}>Reset ai valori originali</button></div>`;
    }
    return `<div class="card"><h4>Reset calibrazione</h4><p class="muted">Il DualShock 4 non permette di rileggere né di ripristinare i valori di fabbrica: nessun programma può farlo. Le modifiche <b>non ancora salvate</b> si annullano con “Annulla (riavvia controller)”; una calibrazione già salvata si corregge solo ricalibrando.</p></div>`;
  },
  async sonyReset() {
    const d = App.drv, o = store.get('ftorig.' + this.devKey(d)); if (!o) return;
    if (!confirm('Riportare la calibrazione ai valori letti il ' + this.fmtDate(o.t, true) + ' e salvarla in modo permanente?')) return;
    await this.ftPrep(); this.ft = o.vals.slice(); await d.writeFinetune(this.ft); await sleep(150);
    await d.savePermanent(v => { const e = $('#edgeP'); if (e) e.style.width = v + '%'; }); this.dirty = false;
    await this.recordSave('Reset ai valori originali', 'valori del primo collegamento (' + this.fmtDate(o.t, true) + ')');
    this.render(); toast('Calibrazione riportata ai valori originali e salvata.', 'ok', 6000);
  },
  /* ---- DS4 riparazione: riscrive centro e range anche se il valore letto è bloccato ---- */
  async ds4Repair() {
    const d = App.drv, slots = this.slots();
    const say = (step, txt, sec) => { this.wiz(`<p class="dim" style="text-align:center">Passo ${step} di 3</p><div class="big-instr">${txt}</div><div class="big-instr" id="rpC"></div>`); return this.pause(sec, l => { const e = $('#rpC'); if (e) e.textContent = Math.max(0, Math.ceil(l)); }); };
    // 1. centro: si va a tempo, perché con la calibrazione rovinata la posizione letta non è affidabile
    await say(1, 'Lascia gli stick, non toccarli', 3);
    await this.begin('riparazione', () => d.centerBegin());
    for (const n of ['in alto a sinistra ↖', 'in alto a destra ↗', 'in basso a sinistra ↙', 'in basso a destra ↘']) {
      await say(1, `Spingi entrambi gli stick <b>${n}</b>`, 3);
      await say(1, 'Lasciali andare e non toccare', 3);
      await d.centerSample();
    }
    await d.centerEnd();
    // 2. range: anche se il valore salta tra gli estremi, i passaggi nei quattro angoli mostrano che lo stick gira
    await say(2, 'Lascia gli stick', 2);
    await d.rangeBegin();
    this.wiz('<p class="dim" style="text-align:center">Passo 2 di 3</p><div class="big-instr">Ruota entrambi gli stick lungo il bordo, lentamente, nei due versi</div><div class="row" id="rpC" style="justify-content:center"></div>');
    const seen = {}, last = {}; slots.forEach(s => { seen[s] = [0, 0, 0, 0]; last[s] = -1; });
    let t0 = null, tt = 0;
    await this.wait(f => {
      if (t0 == null) t0 = f.t; const el = (f.t - t0) / 1000;
      for (const s of slots) { const { x, y } = f[s]; if (Math.abs(x) < 0.3 || Math.abs(y) < 0.3) continue; const k = (x > 0 ? 1 : 0) + (y > 0 ? 2 : 0); if (k !== last[s]) { seen[s][k]++; last[s] = k; } }
      if (f.t - tt > 200) { tt = f.t; const e = $('#rpC'); if (e) e.innerHTML = slots.map(s => `<span class="tag">${Sticks.name(s)}: ${Math.min(...seen[s])} giri su 6</span>`).join('') + `<span class="tag">${Math.floor(el)} s su 20</span>`; }
      if (el >= 20 && slots.every(s => Math.min(...seen[s]) >= 6)) return true;
      if (el > 120) throw new Error('rotazione non rilevata su ' + slots.filter(s => Math.min(...seen[s]) < 6).map(s => Sticks.name(s)).join(' e '));
    });
    await say(2, 'Lascia gli stick', 3);
    await this.end(() => d.rangeEnd());
    // 3. verifica
    const c = await this.stickCheck(slots);
    this.hist('Riparazione stick', c.ok ? 'riuscita' : 'non riuscita: ' + c.why);
    this.wiz(c.ok ? '<h4>Stick riparati (temporaneo)</h4><div class="note g">Sono centrati e arrivano al bordo con tutti i valori intermedi. Premi <b>Salva in modo permanente</b>, altrimenti al riavvio torna il difetto.</div>'
      : `<h4>Riparazione non riuscita</h4><div class="note d">${esc(c.why)}. Ripeti la procedura: se il risultato non cambia, il problema è nel modulo dello stick e non nella calibrazione.</div>`);
  },
  /* ---- DS4 grilletti (beta, sospesa: nessun pulsante la avvia) ---- */
  async ds4Trig() {
    const d = App.drv;
    if (!confirm('Calibrazione grilletti DualShock 4 (sperimentale).\nResta temporanea finché non premi “Salva in modo permanente”: se qualcosa non va, “Annulla (riavvia)” ripristina tutto.\n\nContinuare?')) return;
    await this.begin('grilletti', () => d.trigBegin());
    const steps = [['L', 1, 'Rilascia completamente L2', v => v < 40], ['L', 2, 'Tieni L2 premuto a <b>metà</b>', v => v > 70 && v < 190], ['L', 3, 'Premi L2 <b>fino in fondo</b> e tienilo', v => v > 200],
      ['R', 1, 'Rilascia completamente R2', v => v < 40], ['R', 2, 'Tieni R2 premuto a <b>metà</b>', v => v > 70 && v < 190], ['R', 3, 'Premi R2 <b>fino in fondo</b> e tienilo', v => v > 200]];
    for (let i = 0; i < steps.length; i++) {
      const [s, pos, txt, cond] = steps[i];
      this.wiz(`<div class="steps">${steps.map((x, k) => `<span class="${k < i ? 'done' : k === i ? 'act' : ''}">${x[0]}2 ${['', 'riposo', 'metà', 'fondo'][x[1]]}</span>`).join('')}</div><div class="big-instr">${txt}</div><p class="dim">Valore attuale: <b class="mono" id="tgV">—</b> · il campione viene preso quando il valore è fermo</p>`);
      const buf = [];
      await this.wait(f => {
        const v = s === 'L' ? f.trig.rl : f.trig.rr; const e = $('#tgV'); if (e) e.textContent = v;
        if (!cond(v)) { buf.length = 0; return; } buf.push([f.t, v]); while (buf.length && f.t - buf[0][0] > 500) buf.shift();
        if (buf.length > 5 && f.t - buf[0][0] > 450) { const vs = buf.map(b => b[1]); if (Math.max(...vs) - Math.min(...vs) <= 6) return true; }
      });
      for (let k = 0; k < 2; k++) await d.trigSample(pos, s === 'L' ? 1 : 2);
    }
    this.wiz('<div class="big-instr">Scrittura…</div>'); await this.end(() => d.trigEnd());
    App.trig.L.reset(); App.trig.R.reset();
    this.wiz(`<h4>Grilletti calibrati (temporaneo)</h4><div class="note">Vai su <b>Grilletti</b> e premi lentamente L2 e R2: devono andare da 0 a 255. Se va bene salva, altrimenti premi “Annulla (riavvia)”.</div><div class="sp"></div><button class="btn" onclick="App.show('triggers')">Apri test grilletti</button>`);
    this.hist('Grilletti L2/R2 (beta)', 'completata');
  },

  /* ---- DualSense fine-tuning ---- */
  async ftOpen() { await this.ftPrep(); this.renderFt(); this.wiz('<span class="ok">Fine-tuning pronto.</span> Valori attuali salvati come backup (anche sul browser). Usa i pulsanti automatici o modifica a mano.'); },
  async ftPrep() {
    const d = App.drv;
    this.wiz('Preparazione…');
    let nv = await d.nvStatus();
    if (nv.locked !== true) { await d.nvLock(); nv = await d.nvStatus(); if (nv.locked !== true) throw new Error('Impossibile bloccare la memoria (NVS): fine-tuning non sicuro su questo controller.'); }
    const vals = await d.readFinetune(); if (!vals) throw new Error('Impossibile leggere i parametri interni');
    this.ft = vals.slice(); if (!this.ftOrig) this.ftOrig = vals.slice();
    const key = 'ftbak.' + (d.mac || 'ds5'); const bk = store.get(key, []) || []; bk.push({ t: Date.now(), vals }); store.set(key, bk.slice(-10));
  },
  renderFt() {
    const d = App.drv, box = $('#ftBox'); if (!box || !this.ft) return;
    const key = 'ftbak.' + (d.mac || 'ds5'), bk = store.get(key, []) || [];
    box.innerHTML = `<div class="card hl"><div class="hd"><h4>Fine-tuning DualSense</h4><div class="r"><button class="btn sm" data-calbtn id="ftDl">Scarica backup</button><button class="btn sm" data-calbtn id="ftUl">Carica backup…</button><button class="btn sm danger" data-calbtn id="ftRestore">Ripristina valori iniziali</button></div></div>
      <div class="grid g2"><div>
        <h4>Automatico</h4>
        <div class="row"><button class="btn pri" data-calbtn id="ftAutoC">Centra automaticamente</button><button class="btn pri" data-calbtn id="ftAutoE">Bordo automatico (4 direzioni)</button></div>
        <div class="sp"></div>
        <div class="row"><span>Obiettivo bordo</span><select id="ftTarget"><option value="0.98">98% – margine morbido</option><option value="0.99" selected>99% – preciso (consigliato)</option><option value="0.995">99,5% – al limite</option></select></div>
        <p class="dim" style="font-size:12px">Il centro viene cercato con una ricerca binaria sul valore interno a 16 bit, mediando molte letture: precisione molto superiore alla calibrazione standard. Il bordo viene regolato separatamente per sinistra, destra, alto e basso, così il cerchio diventa uniforme.</p>
        ${bk.length ? `<div class="row"><span class="dim">Backup nel browser:</span><select id="ftBk">${bk.map((b, i) => `<option value="${i}">${esc(new Date(b.t).toLocaleString('it-IT'))}</option>`).reverse().join('')}</select><button class="btn sm" data-calbtn id="ftBkApply">Applica</button></div>` : ''}
      </div><div>
        <h4>Manuale</h4>
        <table class="finetbl"><tbody>${FT_NAMES.map((n, i) => `<tr><td>${FT_DESC[n]}</td><td><button class="btn sm" data-ft="${i}:-50">−50</button><button class="btn sm" data-ft="${i}:-5">−5</button></td><td><input type="number" min="0" max="65535" data-fti="${i}" value="${this.ft[i]}"></td><td><button class="btn sm" data-ft="${i}:5">+5</button><button class="btn sm" data-ft="${i}:50">+50</button></td><td class="mono dim">${this.ftOrig ? (this.ft[i] - this.ftOrig[i] >= 0 ? '+' : '') + (this.ft[i] - this.ftOrig[i]) : ''}</td></tr>`).join('')}</tbody></table>
      </div></div></div>`;
    $$('[data-ft]', box).forEach(b => b.onclick = async () => { const [i, dv] = b.dataset.ft.split(':').map(Number); this.ft[i] = clamp(this.ft[i] + dv, 0, 65535); await d.writeFinetune(this.ft); this.dirty = true; this.updDirty(); this.renderFt(); });
    $$('[data-fti]', box).forEach(inp => inp.onchange = async () => { this.ft[+inp.dataset.fti] = clamp(+inp.value | 0, 0, 65535); await d.writeFinetune(this.ft); this.dirty = true; this.updDirty(); this.renderFt(); });
    $('#ftAutoC').onclick = () => this.runSafe(() => this.ftAutoCenter());
    $('#ftAutoE').onclick = () => this.runSafe(() => this.ftAutoEdges());
    $('#ftRestore').onclick = async () => { if (!this.ftOrig) return; this.ft = this.ftOrig.slice(); await d.writeFinetune(this.ft); this.renderFt(); toast('Valori iniziali riscritti (temporanei).', 'ok'); };
    $('#ftDl').onclick = () => download(`totortool-finetune-${(d.mac || 'ds5').replace(/:/g, '')}-${Date.now()}.json`, JSON.stringify({ device: d.name, mac: d.mac, date: new Date().toISOString(), current: this.ft, initial: this.ftOrig }, null, 1), 'application/json');
    $('#ftUl').onclick = () => { const i = h('input', { type: 'file', accept: '.json' }); i.onchange = async () => { try { const j = JSON.parse(await i.files[0].text()); const v = j.initial || j.current; if (!Array.isArray(v) || v.length !== 12) throw new Error('file non valido'); if (j.mac && d.mac && j.mac !== d.mac && !confirm('Il backup è di un altro controller (' + j.mac + '). Applicarlo comunque?')) return; this.ft = v.map(x => clamp(x | 0, 0, 65535)); await d.writeFinetune(this.ft); this.dirty = true; this.updDirty(); this.renderFt(); toast('Backup applicato (temporaneo).', 'ok'); } catch (e) { toast('Errore: ' + esc(e.message), 'fail'); } }; i.click(); };
    if ($('#ftBkApply')) $('#ftBkApply').onclick = async () => { const b = bk[+$('#ftBk').value]; this.ft = b.vals.slice(); await d.writeFinetune(this.ft); this.dirty = true; this.updDirty(); this.renderFt(); toast('Backup applicato (temporaneo).', 'ok'); };
    if (this.busy) this.setBusy(true);
  },
  async ftSet(i, v) { this.ft[i] = clamp(Math.round(v), 0, 65535); await App.drv.writeFinetune(this.ft); await sleep(70); },
  async ftAutoCenter() {
    const slots = this.slots(); this.dirty = true; this.updDirty();
    const jobs = []; for (const s of slots) for (const ax of ['x', 'y']) jobs.push([s, ax, FT_NAMES.indexOf(s + ax.toUpperCase())]);
    for (let j = 0; j < jobs.length; j++) {
      const [s, ax, idx] = jobs[j], v0 = this.ft[idx];
      const msg = st => this.wiz(`<div class="big-instr">Non toccare gli stick</div><p class="muted">Centro ${Sticks.name(s)} asse ${ax.toUpperCase()} (${j + 1}/${jobs.length}) · ${st}</p>`);
      msg('preparazione…');
      await this.stable(slots, f => this.atRest(f), 300, 0.03);
      const meas = async v => { await this.ftSet(idx, v); await this.wait(f => this.atRest(f) ? true : undefined); await sleep(60); return await this.avg(s, ax, 220); };
      // la direzione (di norma: valore più alto = lettura più negativa) viene verificata sul campo
      let lo = v0 - 2500, hi = v0 + 2500;
      const flo = await meas(lo), fhi = await meas(hi);
      if (!((flo > 0 && fhi < 0) || (flo < 0 && fhi > 0))) { await this.ftSet(idx, v0); throw new Error(`Ricerca del centro non riuscita (${Sticks.name(s)} ${ax.toUpperCase()}): valori riportati a prima.`); }
      const dec = flo > 0;
      for (let k = 0; k < 13; k++) { const mid = Math.round((lo + hi) / 2); msg('iterazione ' + (k + 1) + '/13'); const fm = await meas(mid); if ((fm > 0) === dec) lo = mid; else hi = mid; if (hi - lo <= 2) break; }
      await this.ftSet(idx, (lo + hi) / 2);
    }
    this.renderFt();
    const after = await this.quickRest(slots, 'Verifica: non toccare gli stick…');
    this.wiz(`<h4>Centro regolato (temporaneo)</h4><div class="row">${slots.map(s => `<span class="tag">${Sticks.name(s)}: centro ${after[s] ? f3(after[s].mx) + ' / ' + f3(after[s].my) : '?'}</span>`).join('')}</div><div class="sp"></div><div class="note g">Se il risultato ti convince premi <b>Salva in modo permanente</b>.</div>`);
    this.hist('Fine-tuning centro automatico', slots.map(s => Sticks.name(s) + ' ' + (after[s] ? pct(after[s].off) : '?')).join(', '));
    for (const s of slots) if (after[s]) App.rest[s] = after[s];
  },
  async ftAutoEdges() {
    const slots = this.slots(), target = +($('#ftTarget') ? $('#ftTarget').value : 0.99); this.dirty = true; this.updDirty();
    const dirs = [['L', 180, 'sinistra', '←', 'x'], ['T', 270, 'in alto', '↑', 'y'], ['R', 0, 'destra', '→', 'x'], ['B', 90, 'in basso', '↓', 'y']];
    const tot = slots.length * 4; let n = 0;
    for (const s of slots) for (const [suf, deg, name, ar, ax] of dirs) {
      n++; const idx = FT_NAMES.indexOf(s + suf), v0 = this.ft[idx], inv = suf === 'R' || suf === 'B';
      const show = st => this.wiz(`<div class="steps">${Array.from({ length: tot }, (_, k) => `<span class="${k < n - 1 ? 'done' : k === n - 1 ? 'act' : ''}">${k + 1}</span>`).join('')}</div><div class="big-instr"><div class="arrow">${ar}</div>Tieni lo stick <b>${s === 'L' ? 'SINISTRO' : 'DESTRO'}</b> spinto <b>${name}</b> fino in fondo, fermo</div><p class="muted">${st}</p>`);
      this.target = deg; show('in attesa della posizione…');
      const holding = f => { const p = f[s], r = Math.hypot(p.x, p.y); return r > 0.85 && angDiff(angDeg(p.x, p.y), deg) < 18; };
      await this.stable([s], holding, 300, 0.03);
      const meas = async v => {
        await this.ftSet(idx, v);
        await this.wait(f => { const p = f[s]; return Math.hypot(p.x, p.y) > 0.3 && angDiff(angDeg(p.x, p.y), deg) < 30 ? true : undefined; });
        await sleep(50); return Math.abs(await this.avg(s, ax, 130));
      };
      let lo = v0 - 1500, hi = v0 + 1500;
      let a = await meas(lo), b = await meas(hi);
      const bracket = (x, y) => Math.min(x, y) < target && Math.max(x, y) >= target;
      if (!bracket(a, b)) { lo = v0 - 4500; hi = v0 + 4500; a = await meas(lo); b = await meas(hi); }
      if (!bracket(a, b)) { await this.ftSet(idx, v0); this.target = null; toast(`${Sticks.name(s)} ${name}: regolazione non possibile, valore lasciato invariato.`, 'warn', 6000); continue; }
      const inc = b > a; // di norma: L/T valore più alto = lettura più ampia, R/B il contrario
      if (inc === inv) console.info('fine-tuning: direzione', s + suf, 'diversa dal previsto');
      for (let k = 0; k < 13; k++) {
        const mid = Math.round((lo + hi) / 2), v = await meas(mid);
        show('ricerca ' + (k + 1) + '/13 · lettura ' + pct(v, 1));
        if ((v < target) === inc) lo = mid; else hi = mid;
        if (Math.abs(hi - lo) <= 3) break;
      }
      await this.ftSet(idx, inc ? hi : lo);
      this.target = null;
    }
    this.target = null; this.renderFt();
    const after = await this.measureCirc(slots, 'Verifica');
    App.lastCirc = App.lastCirc || {};
    slots.forEach(s => App.lastCirc[s] = after[s]);
    this.wiz(`<h4>Bordo regolato (temporaneo)</h4><div class="row">${slots.map(s => `<span class="tag">${Sticks.name(s)}: circolarità ${after[s].rms != null ? pct(after[s].rms) : '?'} · ${after[s].dirs ? after[s].dirs.map(x => x.ar + pct(x.r, 0)).join(' ') : ''}</span>`).join('')}</div><div class="sp"></div><div class="note g">Se ti piace premi <b>Salva in modo permanente</b>; altrimenti “Ripristina valori iniziali”.</div>`);
    this.hist('Fine-tuning bordo automatico (obiettivo ' + pct(target, 1) + ')', slots.map(s => Sticks.name(s) + ' ' + (after[s].rms != null ? pct(after[s].rms) : '?')).join(', '));
  },

  /* ================= NINTENDO ================= */
  calKey(slot) { return App.drv.kind === 'JR' ? 'R' : slot; },
  renderSwitch(d, body) {
    $('#calSub').innerHTML = 'Scrive la calibrazione nell’area <b>utente</b> della memoria del controller (la stessa usata dalla console). La calibrazione di fabbrica non viene mai toccata.';
    if (!d.spiOk) { body.innerHTML = '<div class="note d">La memoria di calibrazione non risponde: probabilmente il controller non è originale. Calibrazione disattivata.</div>'; return; }
    const slots = this.slots(), bkKey = 'swbak.' + (d.mac || d.model), bk = store.get(bkKey, []) || [];
    const calRow = (lab, c) => c ? `<td class="mono">${c.cx},${c.cy}</td><td class="mono">+${c.xp}/−${c.xn}</td><td class="mono">+${c.yp}/−${c.yn}</td>` : '<td colspan="3" class="dim">assente</td>';
    body.innerHTML = `${this.lastCard(d)}<div class="sp"></div>${this.precheck()}<div class="sp"></div>
    <div class="grid g2">
      <div class="card"><h4>Calibrazioni in memoria</h4><table><thead><tr><th>Stick</th><th>Tipo</th><th>Centro X,Y</th><th>Range X</th><th>Range Y</th></tr></thead><tbody>
        ${slots.map(s => { const k = this.calKey(s); return `<tr><td rowspan="2">${Sticks.name(s)}<br><span class="tag">in uso: ${esc(d.calSrc[k])}</span></td><td>fabbrica</td>${calRow('f', d.factory[k])}</tr><tr><td>utente</td>${calRow('u', d.user[k])}</tr>`; }).join('')}
      </tbody></table><div class="sp"></div>
      <div class="row"><button class="btn danger" data-calbtn id="swFactory">Reset di tutte le calibrazioni</button>${bk.length ? `<button class="btn" data-calbtn id="swBk">Ripristina backup (${esc(new Date(bk[bk.length - 1].t).toLocaleString('it-IT'))})</button>` : ''}</div></div>
      ${this.liveCard()}
    </div><div class="sp"></div>
    <div class="card hl"><div class="hd"><h4>Nuova calibrazione</h4><div class="r"><button class="btn sm danger" id="calCancel" style="display:none">Interrompi</button></div></div>
      <div class="row"><span>Obiettivo</span><select id="swMargin">
        <option value="t0.08" selected>Circolarità 7–9% (stile console, consigliato per giocare)</option><option value="t0.06">Circolarità 6%</option><option value="t0.10">Circolarità 10%</option><option value="t0.12">Circolarità 12%</option>
        <option value="0.02">Precisa, margine al bordo 2%</option><option value="0.04">Precisa, margine al bordo 4%</option><option value="0.07">Precisa, margine al bordo 7%</option></select><button class="btn pri" data-calbtn id="swStart">Avvia calibrazione</button></div>
      <p class="dim" style="font-size:14px">Con la circolarità obiettivo TotorTool calcola, dai giri che fai, quanto deve sforare il bordo per ottenere l’errore medio scelto. “Precisa” porta lo stick al 100% poco prima del finecorsa.</p>
      <div id="calWiz" class="muted"></div></div>`;
    $('#swStart').onclick = () => this.runSafe(() => this.swCal());
    $('#swFactory').onclick = () => this.runSafe(async () => {
      if (!confirm('Reset di tutte le calibrazioni?\nVengono cancellate le calibrazioni utente di entrambi gli stick e dei sensori di movimento: il controller torna a usare quelle di fabbrica. Prima viene fatta una copia di backup.')) return;
      this.swBackup(d); await d.eraseUserCal('L'); await d.eraseUserCal('R'); try { await d.eraseUserImu(); } catch (e) { console.warn('imu', e); }
      await d.loadCal(); await this.recordSave('Reset di tutte le calibrazioni (fabbrica)', 'stick sinistro, stick destro, sensori di movimento'); this.render(); toast('Calibrazione di fabbrica ripristinata.', 'ok');
    });
    if ($('#swBk')) $('#swBk').onclick = () => this.runSafe(async () => {
      const b = bk[bk.length - 1]; if (!confirm('Riscrivere l’area di calibrazione utente com’era il ' + new Date(b.t).toLocaleString('it-IT') + '?')) return;
      await d.writeRawUser(b.raw); await d.loadCal(); await this.recordSave('Ripristino backup del ' + this.fmtDate(b.t, true), ''); this.render(); toast('Backup ripristinato.', 'ok');
    });
    $('#calCancel').onclick = () => this.cancelWaits();
    this.bindHist();
  },
  swBackup(d) { if (!d.userRaw) return; const key = 'swbak.' + (d.mac || d.model), bk = store.get(key, []) || []; bk.push({ t: Date.now(), raw: d.userRaw }); store.set(key, bk.slice(-10)); },
  async swCal() {
    const d = App.drv, slots = this.slots(), mv = $('#swMargin').value, target = mv.startsWith('t') ? +mv.slice(1) : 0, margin = target ? 0 : +mv;
    const old = { L: { ...d.cal.L }, R: { ...d.cal.R } };
    // 1 centro
    this.wiz('<div class="big-instr">Rilascia gli stick e non toccarli</div>');
    await this.stable(slots, f => this.atRest(f), 500, 0.03);
    const C = {}; slots.forEach(s => C[s] = { x: [], y: [] }); let t0 = null;
    await this.wait(f => { if (t0 == null) t0 = f.t; slots.forEach(s => { C[s].x.push(f[s].rx); C[s].y.push(f[s].ry); }); if (f.t - t0 > 1500) return true; });
    const ctr = {}; slots.forEach(s => ctr[s] = { cx: mean(C[s].x), cy: mean(C[s].y), sx: std(C[s].x), sy: std(C[s].y) });
    // 2 bordo
    const E = {}; slots.forEach(s => E[s] = { xmax: -1e9, xmin: 1e9, ymax: -1e9, ymin: 1e9, hx: [], hy: [], cov: new Uint8Array(72), cw: 0, ccw: 0, la: null, pts: [] });
    this.wiz(`<div class="big-instr">Ruota ${slots.length > 1 ? 'entrambi gli stick' : 'lo stick'} al bordo: 3 giri per verso, lentamente</div><div class="sp"></div><div class="row" id="swSt"></div><div class="sp"></div><button class="btn pri" id="swEnd" disabled>Calcola</button>`);
    let end = false; $('#swEnd').onclick = () => end = true; let tt = 0; const ts = now();
    await this.wait(f => {
      for (const s of slots) {
        const e = E[s], p = f[s];
        e.hx.push(p.rx); e.hy.push(p.ry); if (e.hx.length > 3) { e.hx.shift(); e.hy.shift(); }
        if (e.pts.length < 20000) e.pts.push([p.rx, p.ry]);
        if (e.hx.length === 3) { const mx = [...e.hx].sort((a, b) => a - b)[1], my = [...e.hy].sort((a, b) => a - b)[1]; e.xmax = Math.max(e.xmax, mx); e.xmin = Math.min(e.xmin, mx); e.ymax = Math.max(e.ymax, my); e.ymin = Math.min(e.ymin, my); }
        const r = Math.hypot(p.x, p.y);
        if (r > 0.6) { const a = angDeg(p.x, p.y); e.cov[Math.floor(a / 5) % 72] = 1; if (e.la != null) { let dd = a - e.la; if (dd > 180) dd -= 360; if (dd < -180) dd += 360; if (Math.abs(dd) < 60) { if (dd > 0) e.cw += dd; else e.ccw -= dd; } } e.la = a; } else e.la = null;
      }
      if (f.t - tt > 200) {
        tt = f.t; let ok = f.t - ts > 6000;
        const html = slots.map(s => { const e = E[s], c = e.cov.reduce((a, b) => a + b, 0) / 72; if (c < 1 || e.cw < 1000 || e.ccw < 1000) ok = false; return `<span class="tag">${Sticks.name(s)}: bordo ${pct(c, 0)} · ↻${(e.cw / 360).toFixed(1)} ↺${(e.ccw / 360).toFixed(1)}</span>`; }).join('');
        const el = $('#swSt'); if (el) el.innerHTML = html; const b = $('#swEnd'); if (b) b.disabled = !ok;
      }
      if (end) return true;
    });
    // 3 calcolo
    const nc = {};
    for (const s of slots) {
      const c = ctr[s], e = E[s];
      let m = 1 - margin;
      if (target) { // scala che porta l'errore medio di circolarità all'obiettivo, simulata sui giri appena fatti
        const sim = sc => { const cal = { cx: c.cx, cy: c.cy, xp: (e.xmax - c.cx) * sc, xn: (c.cx - e.xmin) * sc, yp: (e.ymax - c.cy) * sc, yn: (c.cy - e.ymin) * sc };
          return rmsFromSectors(circFromPoints(e.pts.map(([x, y]) => { const dx = x - cal.cx, dy = y - cal.cy; return [clamp(dx >= 0 ? dx / cal.xp : dx / cal.xn, -1, 1), clamp(-(dy >= 0 ? dy / cal.yp : dy / cal.yn), -1, 1)]; }))); };
        const cand = []; for (let sc = 1.05; sc >= 0.6; sc -= 0.005) { const r = sim(sc); if (r != null) cand.push([sc, r]); }
        let mi = 0; cand.forEach((q, i) => { if (q[1] < cand[mi][1]) mi = i; });
        let best = cand[mi]; for (const q of cand.slice(mi)) if (Math.abs(q[1] - target) < Math.abs(best[1] - target)) best = q;
        m = best[0];
      }
      nc[s] = { cx: Math.round(c.cx), cy: Math.round(c.cy), xp: Math.round((e.xmax - c.cx) * m), xn: Math.round((c.cx - e.xmin) * m), yp: Math.round((e.ymax - c.cy) * m), yn: Math.round((c.cy - e.ymin) * m) };
      if (!SWCAL.valid(nc[s])) throw new Error(`${Sticks.name(s)}: valori misurati non plausibili (${JSON.stringify(nc[s])}). Ripeti ruotando fino al bordo.`);
    }
    // anteprima
    for (const s of slots) d.cal[this.calKey(s)] = nc[s];
    const after = await this.measureCirc(slots, 'Anteprima (non ancora scritta)');
    const rows = slots.map(s => `<tr><td>${Sticks.name(s)}</td><td class="mono">${nc[s].cx},${nc[s].cy}</td><td class="mono">+${nc[s].xp}/−${nc[s].xn}</td><td class="mono">+${nc[s].yp}/−${nc[s].yn}</td><td class="mono">${after[s].rms != null ? pct(after[s].rms) : '—'}</td><td class="mono">${ctr[s].sx.toFixed(1)}</td></tr>`).join('');
    this.wiz(`<h4>Anteprima nuova calibrazione</h4><table><thead><tr><th>Stick</th><th>Centro</th><th>Range X</th><th>Range Y</th><th>Circolarità</th><th>Rumore centro</th></tr></thead><tbody>${rows}</tbody></table><div class="sp"></div>
      <div class="row"><button class="btn okb" id="swWrite">Scrivi nel controller</button><button class="btn danger" id="swDiscard">Scarta</button></div>`);
    const w = { done: () => { } }; const choice = await new Promise(res => { w.rej = () => res(false); $('#swWrite').onclick = () => res(true); $('#swDiscard').onclick = () => res(false); this.waits.add(w); }); this.waits.delete(w);
    if (!choice) { d.cal = old; this.wiz('Calibrazione scartata: nessuna modifica al controller.'); return; }
    this.swBackup(d);
    for (const s of slots) await d.writeUserCal(this.calKey(s), nc[s]);
    await d.loadCal();
    await this.recordSave('Calibrazione utente scritta', slots.map(s => Sticks.name(s) + ' circolarità ' + (after[s].rms != null ? pct(after[s].rms) : '?')).join(', '));
    toast('Calibrazione scritta e verificata.', 'ok', 6000);
    this.render(); this.wiz('<span class="ok">Calibrazione scritta e verificata nella memoria del controller.</span> Vale anche sulla console.');
  },

  /* ================= GENERICI / XBOX ================= */
  renderGeneric(d, body) {
    $('#calSub').innerHTML = 'Questo controller non permette di scrivere la calibrazione dal browser. TotorTool calcola la <b>correzione software</b> da impostare nei giochi o in Steam Input.';
    const rows = [];
    for (const s of this.slots()) {
      const r = App.rest[s], sn = App.snap[s], c = App.lastCirc && App.lastCirc[s];
      const dz = (r || sn) ? Math.ceil((Math.max(r ? r.off + r.p2p / 2 : 0, sn ? sn.maxOff : 0) * 1.15 + Sticks.lsb()) * 100) : null;
      rows.push(`<tr><td>${Sticks.name(s)}</td><td class="mono">${r ? f3(r.mx) + ' / ' + f3(r.my) : '—'}</td><td class="mono">${dz != null ? dz + '%' : '—'}</td><td class="mono">${c && c.dirs ? c.dirs.map(x => x.ar + pct(x.r, 0)).join(' ') : '—'}</td><td class="mono">${c && c.dirs ? Math.ceil((1 - Math.min(...c.dirs.map(x => x.r))) * 100) + '%' : '—'}</td></tr>`);
    }
    body.innerHTML = `<div class="grid g2"><div class="card"><h4>Correzione consigliata</h4><table><thead><tr><th>Stick</th><th>Centro misurato</th><th>Zona morta interna</th><th>Bordo per direzione</th><th>Zona morta esterna</th></tr></thead><tbody>${rows.join('')}</tbody></table>
      <div class="sp"></div><div class="row"><button class="btn" onclick="App.show('sticks')">Esegui i test sugli analogici</button></div></div>
      ${this.liveCard()}</div><div class="sp"></div>
      <div class="grid g2">
        <div class="card"><h4>Xbox One / Series</h4><p class="muted">I controller Xbox non hanno una calibrazione utente modificabile: il centro è calcolato dal firmware a ogni accensione. Se c’è drift con zona morta oltre il 10%, il modulo analogico va sostituito (o pulito). Nell’app <b>Accessori Xbox</b> (Windows) puoi solo aggiornare il firmware.</p></div>
        <div class="card"><h4>Controller generici (DirectInput)</h4><p class="muted">Su Windows apri <code>joy.cpl</code> → Proprietà → Impostazioni → <b>Calibra</b>. Su Linux usa <code>jstest-gtk</code> o <code>evdev-joystick --calibrate</code>. Per Switch Pro e DualShock/DualSense usa “Connetti PlayStation / Nintendo” per la calibrazione hardware.</p></div>
      </div>`;
  }
};
if (navigator.hid) navigator.hid.addEventListener('connect', e => Calib.autoReconnect(e.device));
window.addEventListener('beforeunload', e => { if (Calib.dirty) { e.preventDefault(); e.returnValue = ''; } });
