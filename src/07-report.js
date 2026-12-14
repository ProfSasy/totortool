/* ============================ COLLAUDO GUIDATO ============================ */
const Wizard = {
  steps: [], i: 0, timer: null, on: false,
  build() {
    const c = App.drv.caps, S = [];
    S.push({ t: 'Pulsanti', p: 'buttons', x: 'Premi ogni pulsante una volta (anche L3/R3 premendo gli stick). Quando sono tutti verdi si passa da soli al passo successivo.', auto: () => App.drv.buttonDefs.every(d => App.btn.s[d.id] && App.btn.s[d.id].presses > 0), end: () => App.commitButtons(true) });
    S.push({ t: 'Analogici · drift a riposo', p: 'sticks', x: 'Appoggia il controller e non toccare gli stick per 5 secondi.', run: next => { Sticks.stop(); Sticks.rest(next); } });
    S.push({ t: 'Analogici · circolarità', p: 'sticks', x: 'Ruota lentamente gli stick tenendoli al bordo: 3 giri per verso.', run: next => { Sticks.stop(); Sticks.circ(next); } });
    S.push({ t: 'Analogici · ritorno al centro', p: 'sticks', x: 'Segui la freccia: spingi e rilascia in 8 direzioni.', run: next => { Sticks.stop(); Sticks.snap(next); } });
    S.push({ t: 'Analogici · punti morti', p: 'sticks', x: 'Movimenti lenti per almeno 20 secondi, poi premi “Termina” nel riquadro dei test.', run: next => { Sticks.stop(); Sticks.smooth(next); } });
    if (c.trig) S.push({ t: 'Grilletti', p: 'triggers', x: 'Premi lentamente L2 e R2 fino in fondo, 3 volte ciascuno, e rilascia del tutto.', auto: () => App.trig.L.stats().v !== 'none' && App.trig.R.stats().v !== 'none' && App.trig.L.presses >= 3 && App.trig.R.presses >= 3 });
    if (c.rumble) S.push({ t: 'Vibrazione', p: 'rumble', x: 'Prova i due motori con “Solo sinistro” e “Solo destro” e segna l’esito di ciascuno.' + (c.adaptive ? ' Poi prova i grilletti adattivi.' : ''), auto: () => Results.map.has('rumL') && Results.map.has('rumR') && (!c.adaptive || (Results.map.has('adaptL') && Results.map.has('adaptR'))) });
    if (c.imu) S.push({ t: 'Giroscopio', p: 'imu', x: 'Appoggia il controller fermo: parte il test a riposo. Poi ruotalo e inclinalo in tutte le direzioni finché tutti gli assi sono spuntati.', run: () => setTimeout(() => Tests.imuRest(), 600), auto: () => Results.map.has('imuRest') && Results.map.has('imuMove') });
    if (c.touch) S.push({ t: 'Touchpad', p: 'touch', x: 'Passa il dito su tutta la superficie, poi appoggia due dita insieme e fai un click.', auto: () => { const r = Results.map.get('touch'); return r && r.v === 'ok'; } });
    if (c.light || c.player || c.mute) S.push({ t: 'Luci', p: 'lights', x: 'Prova il ciclo RGB e i LED, poi segna l’esito.', auto: () => Results.map.has('leds') });
    S.push({ t: 'Cavo e connettore', p: 'link', x: 'Premi “Avvia test cavo” e muovi delicatamente il cavo vicino al connettore finché il test finisce.', auto: () => Results.map.has('cable') });
    S.push({ t: 'Fine', p: 'report', x: 'Collaudo completato. Qui trovi il report da salvare o stampare.', last: true });
    return S;
  },
  start() { if (!App.drv) { toast('Collega prima un controller.', 'warn'); return; } this.steps = this.build(); this.i = 0; this.on = true; $('#guide').classList.add('on'); this.go(); },
  stop() { this.on = false; clearInterval(this.timer); $('#guide').classList.remove('on'); },
  go() {
    clearInterval(this.timer); const s = this.steps[this.i]; if (!s) return this.stop();
    Sticks.stop(); App.show(s.p);
    $('#gStep').textContent = s.last ? 'Completato' : `Passo ${this.i + 1} di ${this.steps.length - 1}`;
    $('#gTitle').textContent = s.t; $('#gText').textContent = s.x; $('#gProg').style.width = pct(this.i / (this.steps.length - 1), 0);
    $('#gNext').textContent = s.last ? 'Chiudi' : 'Avanti'; $('#gSkip').style.display = s.last ? 'none' : ''; $('#gPrev').disabled = this.i === 0;
    const me = this.i;
    if (s.run) s.run(() => { if (this.on && this.i === me) setTimeout(() => this.next(), 1400); });
    if (s.auto) this.timer = setInterval(() => { if (this.on && this.i === me && s.auto()) { clearInterval(this.timer); setTimeout(() => this.next(), 900); } }, 300);
  },
  next() { const s = this.steps[this.i]; if (s && s.end) s.end(); if (s && s.last) return this.stop(); this.i++; this.go(); },
  skip() { this.i++; this.go(); },
  prev() { if (this.i > 0) { this.i--; this.go(); } }
};

/* ============================ REPORT ============================ */
const AREAS = ['Pulsanti', 'Analogico sx', 'Analogico dx', 'Grilletti', 'Vibrazione', 'Giroscopio', 'Touchpad', 'Luci e audio', 'Connessione'];
const Report = {
  init() {
    $('#gNext').onclick = () => Wizard.next(); $('#gSkip').onclick = () => Wizard.skip(); $('#gPrev').onclick = () => Wizard.prev(); $('#gStop').onclick = () => Wizard.stop();
    $('#repWizard').onclick = () => Wizard.start();
    $('#repTxt').onclick = () => download(this.fname('txt'), this.text());
    $('#repJson').onclick = () => download(this.fname('json'), JSON.stringify(this.json(), null, 2), 'application/json');
    $('#repPrint').onclick = () => window.print();
    $('#repClear').onclick = () => { if (confirm('Cancellare tutti i risultati?')) Results.clear(); };
  },
  fname(ext) { const d = App.drv; return `TotorTool-collaudo-${(d ? d.name : 'controller').replace(/[^\w]+/g, '_')}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`; },
  sorted() { return Results.list().sort((a, b) => (AREAS.indexOf(a.area) - AREAS.indexOf(b.area)) || a.name.localeCompare(b.name)); },
  score() {
    const l = Results.list().filter(r => r.v !== 'info'); if (!l.length) return null;
    const s = Math.round(mean(l.map(r => ({ ok: 100, warn: 60, fail: 0 }[r.v] ?? 100))));
    const v = l.some(r => r.v === 'fail') ? 'fail' : l.some(r => r.v === 'warn') ? 'warn' : 'ok';
    return { s, v, n: l.length, txt: { ok: 'Collaudo superato', warn: 'Funzionante, con riserve', fail: 'Da riparare' }[v] };
  },
  render() {
    const sc = this.score();
    $('#repScore').innerHTML = sc ? lcdVal(sc.s) + '<span class="u">/100</span>' : lcdVal('—');
    $('#repVerdict').innerHTML = sc ? verdictEl(sc.v, sc.txt) : verdictEl('none', 'nessun test');
    $('#repCount').textContent = sc ? `${Results.list().length} risultati · ${new Date().toLocaleString('it-IT')}` : 'Esegui i test o il collaudo guidato.';
    const kv = $('#repDev'); kv.innerHTML = '';
    if (App.drv) { kv.append(h('dt', {}, 'Modello'), h('dd', {}, App.drv.name)); for (const [k, v] of App.drv.info.slice(0, 8)) kv.append(h('dt', {}, k), h('dd', {}, v)); }
    const tb = $('#repTable tbody'); tb.innerHTML = '';
    for (const r of this.sorted()) tb.append(h('tr', {}, h('td', {}, r.area), h('td', {}, r.name), h('td', { html: verdictEl(r.v) }), h('td', { class: 'mono' }, r.value), h('td', { class: 'muted' }, r.detail)));
    if (!Results.list().length) tb.append(h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'Nessun risultato ancora.')));
  },
  json() { const d = App.drv; return { tool: 'TotorTool', date: new Date().toISOString(), device: d ? { name: d.name, conn: d.conn, info: Object.fromEntries(d.info) } : null, score: this.score(), results: this.sorted() }; },
  text() {
    const d = App.drv, sc = this.score(), V = { ok: 'OK', warn: 'ATTENZIONE', fail: 'GUASTO', info: 'INFO' };
    let t = `TotorTool – Report di collaudo\n${new Date().toLocaleString('it-IT')}\n${'='.repeat(48)}\n`;
    if (d) { t += `Controller: ${d.name}\n`; for (const [k, v] of d.info) t += `  ${k}: ${v}\n`; }
    t += `\nESITO: ${sc ? sc.txt + ' (punteggio ' + sc.s + '/100)' : 'nessun test'}\n${'-'.repeat(48)}\n`;
    let area = '';
    for (const r of this.sorted()) { if (r.area !== area) { area = r.area; t += `\n[${area}]\n`; } t += `  ${V[r.v].padEnd(10)} ${r.name}: ${r.value}${r.detail ? '\n             ' + r.detail : ''}\n`; }
    return t;
  }
};

/* ============================ AVVIO ============================ */
window.App = App;
document.addEventListener('DOMContentLoaded', () => App.init());
