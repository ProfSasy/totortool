#!/usr/bin/env python3
"""Test di TotorTool con controller simulati (Playwright + Chromium).

Uso:
  python tests/run.py              tutti gli scenari
  python tests/run.py ds4 edge     solo alcuni scenari
Variabili d'ambiente:
  CHROME_PATH   eseguibile di Chrome/Chromium da usare (facoltativo)
Esce con codice 1 se una verifica fallisce; gli screenshot degli errori finiscono in tests/out/.
"""
import asyncio, json, os, sys, threading, time, traceback
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'out')
MOCK = open(os.path.join(ROOT, 'tests', 'mock.js'), encoding='utf-8').read()
FILE_URL = 'file://' + os.path.join(ROOT, 'index.html')
os.makedirs(OUT, exist_ok=True)


class Fail(Exception):
    pass


def check(cond, msg):
    if not cond:
        raise Fail(msg)
    print('    ✓', msg)


# ---------- server locale (serve per il service worker) ----------
class Handler(SimpleHTTPRequestHandler):
    bump = False

    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split('?')[0]
        if Handler.bump and path in ('/sw.js', '/changelog.json'):
            body = open(os.path.join(ROOT, path[1:]), encoding='utf-8').read()
            if path == '/sw.js':
                body = body.replace("const VERSION = '", "const VERSION = 'nuova-")
            else:
                cl = json.loads(body)
                cl.insert(0, {'rel': cl[0]['rel'] + 1, 'date': cl[0]['date'], 'title': 'Versione di prova', 'items': ['Novità finta per il test']})
                body = json.dumps(cl, ensure_ascii=False)
            data = body.encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/javascript' if path.endswith('.js') else 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)
            return
        return super().do_GET()


def start_server():
    srv = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# ---------- utilità ----------
async def page_for(browser, mode, extra='', url=FILE_URL, ctx=None):
    ctx = ctx or await browser.new_context(viewport={'width': 1440, 'height': 950}, accept_downloads=True)
    pg = await ctx.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
    await pg.add_init_script(f"window.__MOCK='{mode}';\n" + MOCK + extra)
    await pg.goto(url)
    return pg


async def connect(pg, mode):
    if mode == 'xbox':
        await pg.wait_for_timeout(2300)
        await pg.select_option('#gpSelect', '0')
    else:
        await pg.click('#btnHid')
    await pg.wait_for_timeout(2300)


async def text(pg, sel):
    return (await pg.inner_text(sel)).replace('\n', ' ')


async def wait_text(pg, sel, words, timeout=30, every=0.5, on_tick=None):
    t0 = time.time()
    while time.time() - t0 < timeout:
        t = await text(pg, sel)
        if on_tick:
            await on_tick(t)
        if any(w in t for w in words):
            return t
        await pg.wait_for_timeout(int(every * 1000))
    raise Fail(f'attesa scaduta su {sel}: {words}')


async def wait_js(pg, expr, timeout=30):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if await pg.evaluate(expr):
            return
        await pg.wait_for_timeout(400)
    raise Fail('attesa scaduta: ' + expr)


async def rest(pg):
    await pg.evaluate("__sim.script=null;__sim.L={x:0,y:0};__sim.R={x:0,y:0}")


async def save_checked(pg, timeout=20):
    """Salva in modo permanente superando il controllo degli stick (riposo + un giro)."""
    await rest(pg)
    await pg.click('#calSave')
    await wait_text(pg, '#calWiz', ['Ora ruota'], timeout, 0.2)
    await pg.evaluate("__sim.rotate(2500,1)")
    await wait_js(pg, "!Calib.busy", timeout)
    await rest(pg)


UNLOCK = "__sim.log.some(l=>l[0]=='set'&&l[1]==0xa0&&l[2][0]==10&&l[2][1]==2)"  # sblocco memoria = salvataggio permanente


def pct(s):
    """'7.9%' -> 7.9"""
    return float(s.strip().rstrip('%'))


# ---------- scenari ----------
async def sc_ds4_tests(b):
    pg = await page_for(b, 'ds4')
    await connect(pg, 'ds4')
    check('DualShock 4' in await text(pg, '#devName'), 'DS4 riconosciuto')
    check('Sony originale' in await text(pg, '#devKv'), 'controllo originalità')
    ev = pg.evaluate
    await pg.click('[data-p=buttons]')
    for n in await ev("App.drv.buttonDefs.map(d=>d.id)"):
        await ev(f"__sim.btn['{n}']=true"); await pg.wait_for_timeout(50)
        await ev(f"__sim.btn['{n}']=false"); await pg.wait_for_timeout(40)
    await ev("(async()=>{for(let i=0;i<3;i++){__sim.btn.cross=true;await new Promise(r=>setTimeout(r,9));__sim.btn.cross=false;await new Promise(r=>setTimeout(r,9));}})()")
    await pg.wait_for_timeout(700)
    check(await ev("App.btn.s.cross.chatter>0"), 'rimbalzo del tasto rilevato')
    await pg.click('[data-p=sticks]')
    await pg.click('[data-stest=rest]'); await pg.wait_for_timeout(5800)
    t = await text(pg, '#stestBox')
    check('centro' in t and ('Attenzione' in t or 'Guasto' in t), 'drift simulato dello stick sinistro segnalato')
    await pg.click('[data-stest=circ]'); await ev("__sim.rotate(5000,3)")
    await wait_text(pg, '#stestBox', ['errore circolarità'], 25)
    check(True, 'test di circolarità completato')
    await pg.click('[data-stest=snap]'); await ev("__sim.follow(()=>App.snapTarget)")
    await wait_text(pg, '#stestBox', ['dispersione'], 30)
    await rest(pg)
    check(True, 'test ritorno al centro completato')
    await pg.click('[data-p=triggers]')
    await ev("(async()=>{for(let k=0;k<3;k++){for(let v=0;v<=255;v+=3){__sim.l2=v;__sim.r2=v;await new Promise(r=>setTimeout(r,8));}for(let v=255;v>=0;v-=5){__sim.l2=v;__sim.r2=v;await new Promise(r=>setTimeout(r,6));}__sim.l2=0;__sim.r2=0;await new Promise(r=>setTimeout(r,500));}})()")
    await pg.wait_for_timeout(5500)
    check('OK' in await text(pg, '#vTL'), 'grilletto sinistro OK')
    await pg.click('[data-p=imu]'); await pg.click('#imuRest'); await pg.wait_for_timeout(4500)
    check('OK' in await text(pg, '#vImu'), 'giroscopio a riposo OK')
    await pg.click('[data-p=link]'); await pg.wait_for_timeout(1500)
    check(await ev("App.link.rate()>150"), 'frequenza dati > 150 Hz')
    await pg.click('[data-p=report]'); await pg.wait_for_timeout(300)
    check(await ev("Results.list().length>=8"), 'report con almeno 8 risultati')
    check(await ev("Report.text().includes('TotorTool – Report di collaudo')"), 'report esportabile')
    return pg


async def sc_ds4_calib(b):
    pg = await page_for(b, 'ds4')
    await connect(pg, 'ds4'); ev = pg.evaluate
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#calCenter'); await ev("__sim.follow(()=>Calib.target)")
    t = await wait_text(pg, '#calWiz', ['completata', 'Errore'], 40)
    await rest(pg)
    check('completata' in t, 'calibrazione del centro completata')
    check(await ev("Math.abs(App.rest.L.off)<0.01"), 'drift dello stick sinistro corretto (<1%)')
    await pg.click('#calRange'); await pg.wait_for_timeout(800); await ev("__sim.rotate(9000,3)")
    await wait_js(pg, "document.getElementById('rgEnd') && !document.getElementById('rgEnd').disabled", 30)
    await ev("document.getElementById('rgEnd').click()"); await pg.wait_for_timeout(2500)
    await ev("__sim.rotate(6000,2)")
    t = await wait_text(pg, '#calWiz', ['completato', 'Errore'], 30)
    check('completato' in t, 'range completato')
    await save_checked(pg)
    check(await ev("__sim.nv")==1 and await ev("__sim.log.some(l=>l[0]=='set'&&l[1]==0xa0&&l[2][1]==2)"), 'salvataggio permanente (sblocco e blocco memoria)')
    check('/' in await ev("App.drv.info.find(r=>r[0]=='Ultima calibrazione')[1]"), 'data dell’ultima calibrazione registrata')
    # grilletti: sospesi nell'interfaccia, ma la sequenza dei comandi resta verificata
    check(await ev("!document.getElementById('calTrig') && document.getElementById('cardTrig').innerText.includes('sospesa')"), 'calibrazione grilletti DS4 non avviabile')
    await ev("__sim.log=[]")
    await ev("void Calib.runSafe(()=>Calib.ds4Trig())"); await pg.wait_for_timeout(500)
    for side in ('l2', 'r2'):
        for v in (0, 130, 255):
            await ev(f"__sim.{side}={v}"); await pg.wait_for_timeout(1300)
        await ev(f"__sim.{side}=0")
    await pg.wait_for_timeout(1200)
    seq = await ev("JSON.stringify(__sim.log.filter(l=>l[0]=='set'&&l[1]==0x90).map(l=>l[2].slice(0,4)))")
    exp = [[1,3,0,3],[3,3,1,1],[3,3,1,1],[3,3,2,1],[3,3,2,1],[3,3,3,1],[3,3,3,1],[3,3,1,2],[3,3,1,2],[3,3,2,2],[3,3,2,2],[3,3,3,2],[3,3,3,2],[2,3,0,3]]
    check(json.loads(seq) == exp, 'comandi della calibrazione grilletti identici a ds4-tools')
    return pg


BROKEN = "\n__sim.offL={x:0.02,y:0.03};__sim.offR={x:-0.03,y:0.02};for(const s of ['L','R'])__sim.scale[s]={xp:5000,xn:5000,yp:5000,yn:5000};"


async def sc_ds4_guard(b):
    """Salvataggio bloccato se gli stick sono rovinati o se una procedura è rimasta a metà."""
    # come nel guasto vero: ogni asse vale solo 0 o 255
    pg = await page_for(b, 'ds4', BROKEN)
    await connect(pg, 'ds4'); ev = pg.evaluate
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#calCenter')
    await wait_js(pg, "!!document.getElementById('stuckHint')", 12)
    check('Riparazione stick bloccati' in await text(pg, '#stuckHint'), 'stick bloccati: il centro avvisa invece di aspettare per sempre')
    await pg.click('#calCancel'); await wait_js(pg, "!Calib.busy", 5)
    check(await ev("Calib.openStep()") is None, 'interrotto prima di iniziare: nessuna procedura aperta')
    await ev("__sim.log=[]"); await pg.click('#calSave')
    t = await wait_text(pg, '#calWiz', ['Non ho salvato'], 15)
    check('a riposo non è al centro' in t and not await ev(UNLOCK), 'stick bloccati: salvataggio rifiutato, memoria mai sbloccata')
    # a riposo sembrano centrati, ma girandoli saltano da un estremo all'altro
    await ev("__sim.noise=0;__sim.offL={x:0,y:0};__sim.offR={x:0,y:0}")
    await pg.click('#calSave'); await wait_text(pg, '#calWiz', ['Ora ruota'], 10, 0.2); await ev("__sim.rotate(12000,6)")
    t = await wait_text(pg, '#calWiz', ['Non ho salvato'], 45)
    check('valori intermedi' in t and not await ev(UNLOCK), 'nessun valore intermedio: salvataggio rifiutato')
    await pg.close()
    # procedura interrotta a metà
    pg = await page_for(b, 'ds4', "\n__sim.offL={x:0,y:0};__sim.offR={x:0,y:0};")
    await connect(pg, 'ds4'); ev = pg.evaluate
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#calRange'); await wait_js(pg, "!!document.getElementById('rgEnd')", 10)
    await pg.click('#calCancel'); await wait_js(pg, "!Calib.busy", 5)
    check('rimasta a metà' in await text(pg, '#calOpen'), 'range interrotto: avviso visibile')
    check(await ev("['calSave','calCenter','calRange','calRepair','tgtGuided'].every(i=>document.getElementById(i).disabled) && !document.getElementById('calUndo').disabled"), 'resta attivo solo “Annulla (riavvia controller)”')
    await ev("void Calib.save()"); await pg.wait_for_timeout(500)
    check(not await ev(UNLOCK), 'range interrotto: nessun salvataggio nemmeno forzando la chiamata')
    await pg.reload(); await connect(pg, 'ds4'); await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    check(await ev("document.getElementById('calSave').disabled"), 'il blocco resta dopo aver ricaricato la pagina')
    await pg.click('#calUndo'); await pg.wait_for_timeout(500)
    check(await ev("__sim.log.some(l=>l[0]=='set'&&l[1]==0xa0&&l[2][0]==4)") and await ev("Calib.openStep()") is None, 'riavvio inviato e blocco tolto')
    # cavo staccato durante una procedura
    await pg.reload(); await connect(pg, 'ds4'); await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#calRange'); await wait_js(pg, "!!document.getElementById('rgEnd')", 10)
    await ev("App.lost()"); await pg.wait_for_timeout(500)
    check(await ev("!Calib.busy"), 'cavo staccato: la procedura si chiude da sola')
    await connect(pg, 'ds4'); await pg.wait_for_timeout(300)
    check(await ev("document.getElementById('calSave').disabled"), 'cavo staccato a metà: al ricollegamento non si può salvare')
    return pg


async def sc_ds4_repair(b):
    """Riparazione: da stick bloccati agli estremi a stick proporzionali, poi salvataggio."""
    pg = await page_for(b, 'ds4', BROKEN)
    await connect(pg, 'ds4'); ev = pg.evaluate
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    check(await ev("Math.abs(App.cur.L.x)>0.99"), 'guasto simulato: stick bloccato all’estremo')
    await pg.click('#calRepair')

    async def move(t):
        if 'Spingi' in t:
            x, y = (-1 if 'sinistra' in t else 1), (-1 if 'alto' in t else 1)
            await ev(f"__sim.script=null;__sim.L={{x:{x*.7},y:{y*.7}}};__sim.R={{x:{x*.7},y:{y*.7}}}")
        elif 'uota' in t:
            if not await ev("!!__sim.script"): await ev("__sim.rotate(9000,5)")
        else:
            await rest(pg)
    t = await wait_text(pg, '#calWiz', ['Stick riparati', 'non riuscita', 'Errore'], 110, 0.2, on_tick=move)
    await rest(pg); await pg.wait_for_timeout(200)
    check('Stick riparati' in t, 'riparazione completata')
    check(await ev("Math.hypot(App.cur.L.x,App.cur.L.y)<0.05 && Math.hypot(App.cur.R.x,App.cur.R.y)<0.05"), 'stick centrati')
    check(await ev("Object.values(__sim.scale.L).concat(Object.values(__sim.scale.R)).every(v=>v>0.8&&v<1.3)"), 'range riscritto con valori sensati')
    await ev("__sim.log=[]"); await save_checked(pg)
    check(await ev(UNLOCK) and await ev("__sim.nv") == 1, 'riparazione salvata e memoria di nuovo protetta')
    return pg


async def sc_ds4_target(b):
    pg = await page_for(b, 'ds4', "\n__sim.offL={x:0,y:0};__sim.offR={x:0,y:0};")
    await connect(pg, 'ds4'); ev = pg.evaluate
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#tgtGuided'); await pg.wait_for_timeout(500)
    await ev("__sim.rotate(5000,2)")
    await wait_js(pg, "!!document.getElementById('rgEnd')", 30)
    await ev("__sim.rotate(7000,3,Calib._rho.L/1.08)")
    await wait_js(pg, "document.getElementById('rgEnd') && !document.getElementById('rgEnd').disabled", 30)
    await ev("document.getElementById('rgEnd').click()"); await pg.wait_for_timeout(1500)
    await ev("__sim.rotate(5000,2)")
    await wait_text(pg, '#calWiz', ['obiettivo (temporaneo)'], 30)
    r = await ev("App.lastCirc.L.rms*100")
    check(7 <= r <= 9, f'DS4 circolarità guidata nell’intervallo 7–9% ({r:.1f}%)')
    return pg


async def rotate_when_asked(pg):
    async def tick(t):
        if 'ruota' in t.lower() and not await pg.evaluate("!!__sim.script"):
            await pg.evaluate("__sim.rotate(4500,2)")
    return tick


async def sc_ds5(b):
    pg = await page_for(b, 'ds5')
    await connect(pg, 'ds5'); ev = pg.evaluate
    check('DualSense' in await text(pg, '#devName'), 'DualSense riconosciuto')
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#calFtOpen'); await pg.wait_for_timeout(1200)
    await pg.click('#ftAutoC')
    await wait_text(pg, '#calWiz', ['regolato', 'Errore', 'non riuscita'], 90)
    ft = await ev("__sim.ft")
    check(abs(ft[8] - 33398) <= 6 and abs(ft[9] - 32348) <= 6, f'centro automatico trovato (LX {ft[8]}, LY {ft[9]})')
    await pg.click('#tgtAuto')
    await wait_text(pg, '#calWiz', ['regolata', 'Errore'], 120, on_tick=await rotate_when_asked(pg))
    r = await ev("[App.lastCirc.L.rms*100, App.lastCirc.R.rms*100]")
    check(all(7 <= x <= 9 for x in r), f'circolarità automatica 7–9% ({r[0]:.1f}% / {r[1]:.1f}%)')
    await save_checked(pg)
    check('verificata' in await ev("App.drv.info.find(r=>r[0]=='Ultima calibrazione')[1]"), 'ultima calibrazione verificata')
    await ev("__sim.ft[4]+=900")
    await pg.click('#calReset'); await pg.wait_for_timeout(2500)
    check(await ev("__sim.ft[4]") == 53500, 'reset ai valori del primo collegamento')
    return pg


async def sc_edge(b):
    pg = await page_for(b, 'edge')
    await connect(pg, 'edge'); ev = pg.evaluate
    check('Modulo stick sx' in await text(pg, '#devKv'), 'codici dei moduli letti')
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#calCenter'); await ev("__sim.follow(()=>Calib.target)")
    t = await wait_text(pg, '#calWiz', ['completata', 'Errore'], 40)
    await rest(pg)
    check('completata' in t, 'centro Edge (doppia conferma) completato')
    await ev("__sim.log=[]")
    await save_checked(pg)
    seq = json.loads(await ev("JSON.stringify(__sim.log.filter(l=>l[0]=='set'&&l[1]==0x80).map(l=>l[2].slice(0,4)))"))
    exp = [[21,6,0,11],[21,6,1,11],[3,2,101,50],[12,4,0,0]]
    check(seq[:4] == exp and seq[5:8] == [[21,4,0,8],[21,4,1,8],[3,1,0,0]] and seq[4][:2] == [12,1], 'sequenza di salvataggio nei moduli identica al tool originale')
    check(await ev("__sim.modWrites") == 1 and await ev("__sim.mods[0]") == 'locked', 'moduli scritti e ribloccati')
    return pg


async def sc_switch(b):
    pg = await page_for(b, 'switch')
    await connect(pg, 'switch'); ev = pg.evaluate
    check('Switch Pro' in await text(pg, '#devName'), 'Switch Pro riconosciuto')
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    await pg.click('#swStart'); await pg.wait_for_timeout(2500); await ev("__sim.rotate(9000,3)")
    await wait_js(pg, "document.getElementById('swEnd') && !document.getElementById('swEnd').disabled", 40)
    await ev("document.getElementById('swEnd').click()"); await pg.wait_for_timeout(600); await ev("__sim.rotate(6000,2)")
    await wait_js(pg, "!!document.getElementById('swWrite')", 30)
    import re
    vals = [float(x) for x in re.findall(r'(\d+\.\d)%', await text(pg, '#calWiz'))]
    check(len(vals) >= 2 and all(7 <= v <= 9 for v in vals[:2]), f'Switch circolarità obiettivo 7–9% ({vals[:2]})')
    await pg.click('#swWrite'); await pg.wait_for_timeout(2500)
    check(await ev("App.drv.calSrc.L") == 'utente', 'calibrazione utente scritta e riletta')
    check(await ev("__sim.spi[0x8010]==0xB2 && __sim.spi[0x8011]==0xA1"), 'firma della calibrazione utente presente')
    await pg.click('#swFactory'); await pg.wait_for_timeout(2500)
    check(await ev("[0x8010,0x801B,0x8026].every(a=>__sim.spi[a]==0xFF)"), 'reset: calibrazioni utente stick e sensori cancellate')
    check(await ev("App.drv.calSrc.L") == 'fabbrica', 'torna alla calibrazione di fabbrica')
    return pg


async def sc_xbox(b):
    pg = await page_for(b, 'xbox')
    await connect(pg, 'xbox'); ev = pg.evaluate
    check(await ev("App.drv.family") == 'xbox', 'Xbox riconosciuto come Xbox')
    check(await ev("App.drv.buttonDefs[0].label") == 'A', 'nomi dei tasti Xbox')
    await pg.click('[data-p=rumble]'); await pg.click('[data-rm=L]'); await pg.wait_for_timeout(300)
    check(await ev("__sim.log.some(l=>l[0]=='vib')"), 'vibrazione inviata')
    await pg.click('[data-p=calib]'); await pg.wait_for_timeout(300)
    check('correzione software' in await text(pg, '#calSub'), 'pagina calibrazione: solo correzione software')
    return pg


async def sc_wizard(b):
    pg = await page_for(b, 'ds4')
    await connect(pg, 'ds4')
    await pg.click('#btnWizard'); await pg.wait_for_timeout(400)
    seen = []
    for _ in range(14):
        t = await text(pg, '#gTitle'); seen.append(t)
        if t == 'Fine':
            await pg.click('#gNext'); break
        await pg.click('#gSkip'); await pg.wait_for_timeout(200)
    check(seen[-1] == 'Fine' and len(seen) >= 10, f'collaudo guidato percorribile ({len(seen)} passi)')
    return pg


async def sc_diag(b):
    pg = await page_for(b, 'ds4')
    await connect(pg, 'ds4'); ev = pg.evaluate
    await pg.click('[data-p=help]')
    await ev("document.getElementById('diagDur').innerHTML='<option value=\"3\">3 s</option>'")
    async with pg.expect_download(timeout=20000) as dl:
        await pg.click('#diagStart')
        await ev("__sim.btn.cross=true"); await pg.wait_for_timeout(300); await ev("__sim.btn.cross=false")
    f = await (await dl.value).path()
    log = json.load(open(f))
    types = {e[1] for e in log['events']}
    check({'in', 'ui'} <= types, 'log con pacchetti in ingresso e passi dell’interfaccia')
    check(log['device']['model'] == 'DS4' and log['anonymized'], 'log con dati del controller, anonimo')
    raw = json.dumps(log)
    check('665544332211' not in raw and '112233445566' not in raw and '66:55:44' not in raw, 'MAC nascosto nel log')
    # comandi: una calibrazione registra feature report inviati e ricevuti
    await ev("document.getElementById('diagDur').innerHTML='<option value=\"4\">4 s</option>'")
    async with pg.expect_download(timeout=20000) as dl:
        await pg.click('#diagStart')
        await ev("App.drv.nvStatus()"); await pg.wait_for_timeout(300)
    log = json.load(open(await (await dl.value).path()))
    types = {e[1] for e in log['events']}
    check({'fset', 'fget'} <= types, 'log con feature report inviati e ricevuti')
    return pg


async def sc_update(b):
    srv = start_server()
    url = f'http://127.0.0.1:{srv.server_address[1]}/'
    Handler.bump = False
    pg = await page_for(b, 'ds4', url=url)
    await pg.wait_for_timeout(2500)
    check(await pg.evaluate("!!navigator.serviceWorker.controller"), 'service worker attivo')
    v1 = await text(pg, '#appVer')
    check(await pg.evaluate("document.querySelectorAll('#newsList .news').length>=4"), 'pagina Novità con lo storico')
    Handler.bump = True
    await pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())")
    await wait_js(pg, "document.getElementById('updBar').classList.contains('on')", 20)
    await pg.wait_for_timeout(800)
    check('Versione di prova' in await text(pg, '#updNews'), 'banner con le novità della nuova versione')
    await pg.click('#updGo'); await pg.wait_for_timeout(2500)
    check(await pg.evaluate("!!navigator.serviceWorker.controller"), 'pagina ricaricata con la nuova versione')
    Handler.bump = False
    srv.shutdown()
    return pg


async def sc_pad(b):
    """Controller virtuale: tutti i disegni, anteprima interattiva, movimento reale, inclinazione, vibrazione."""
    pg = await page_for(b, 'ds4')
    ev = pg.evaluate
    await pg.wait_for_timeout(400)
    for k in ['ds4', 'ds5', 'edge', 'xbox', 'elite', 'pro', 'jl', 'jr', 'gen']:
        await pg.select_option('#padModel', k)
        await pg.wait_for_timeout(80)
        n = await ev("document.querySelectorAll('#padView .pk').length")
        check(n >= (10 if k in ('jl', 'jr') else 12), f'disegno {k}: {n} parti interattive')
    await pg.select_option('#padModel', 'ds4')
    await pg.wait_for_timeout(100)
    # anteprima: premo un tasto e trascino uno stick
    box = await pg.locator('#padView [data-k=south] .bf').bounding_box()
    await pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    await pg.mouse.down(); await pg.wait_for_timeout(120)
    check(await ev("document.querySelector('#padView [data-k=south]').classList.contains('on')"), 'anteprima: il tasto cliccato si illumina')
    check('Premuti ora' in await wait_text(pg, '#padRead', ['Premuti ora'], 3, 0.1), 'anteprima: elenco dei tasti premuti')
    await pg.mouse.up(); await pg.wait_for_timeout(120)
    check(not await ev("document.querySelector('#padView [data-k=south]').classList.contains('on')"), 'anteprima: al rilascio si spegne')
    sb = await pg.locator('#padView [data-k=L] .sb').bounding_box()
    cx, cy = sb['x'] + sb['width'] / 2, sb['y'] + sb['height'] / 2
    await pg.mouse.move(cx, cy); await pg.mouse.down(); await pg.mouse.move(cx + 80, cy, steps=5); await pg.wait_for_timeout(120)
    tx = await ev("+document.querySelector('#padView [data-k=L] .cap').getAttribute('transform').match(/translate\\(([-\\d.]+)/)[1]")
    check(tx > 10, f'anteprima: stick trascinato a destra ({tx:.1f})')
    await pg.mouse.up(); await pg.wait_for_timeout(600)
    tx = await ev("+document.querySelector('#padView [data-k=L] .cap').getAttribute('transform').match(/translate\\(([-\\d.]+)/)[1]")
    check(abs(tx) < 0.5, 'anteprima: lo stick torna al centro da solo')
    # controller vero (simulato)
    await connect(pg, 'ds4')
    opt = await ev("document.querySelector('#padModel').options[0].textContent")
    check('DualShock 4' in opt, 'modello scelto da solo: ' + opt)
    await ev("__sim.btn.cross=true; __sim.l2=255; __sim.L={x:1,y:0}; __sim.touch=[960,470]")
    await pg.wait_for_timeout(300)
    check(await ev("document.querySelector('#padView [data-k=south]').classList.contains('on')"), 'Croce premuta sul controller → accesa nel disegno')
    hl2 = await ev("+document.querySelector('#padView [data-k=l2] .tf').getAttribute('height')")
    check(hl2 > 40, f'L2 a fondo → grilletto pieno ({hl2})')
    tx = await ev("+document.querySelector('#padView [data-k=L] .cap').getAttribute('transform').match(/translate\\(([-\\d.]+)/)[1]")
    check(tx > 12, f'stick sinistro a destra → si sposta nel disegno ({tx:.1f})')
    check(await ev("document.querySelectorAll('#padView .fingers circle').length") == 1, 'dito sul touchpad disegnato')
    await ev("__sim.btn.cross=false; __sim.l2=0; __sim.L={x:0,y:0}; __sim.touch=null")
    await pg.wait_for_timeout(200)
    await ev("__sim.acc=[0.5,0,0.866]")
    await pg.wait_for_timeout(900)
    tr = await ev("document.getElementById('padTiltWrap').style.transform")
    ry = float(tr.split('rotateY(')[1].split('deg')[0])
    check(20 < abs(ry) < 40, f'inclinazione seguita dal disegno ({ry:.0f}°)')
    await ev("App.drv.rumble(200, 80)"); await pg.wait_for_timeout(150)
    check(await ev("document.querySelector('#padView svg').classList.contains('shake')"), 'vibrazione: il disegno trema')
    await ev("App.drv.rumble(0, 0)"); await pg.wait_for_timeout(150)
    check(not await ev("document.querySelector('#padView svg').classList.contains('shake')"), 'vibrazione ferma: il disegno si ferma')
    await ev("App.drv.light(255, 0, 0)"); await pg.wait_for_timeout(150)
    check('255' in await ev("getComputedStyle(document.querySelector('#padView [data-k=light]')).getPropertyValue('--lc')"), 'barra luminosa del colore impostato')
    await pg.locator('#padCard').screenshot(path=os.path.join(OUT, 'pad-ds4.png'))
    # Xbox e Switch
    for mode, want, key in [('xbox', 'Xbox (One / Series)', 'b0'), ('switch', 'Switch Pro Controller', 'b')]:
        p2 = await page_for(b, mode); await connect(p2, mode)
        o = await p2.evaluate("document.querySelector('#padModel').options[0].textContent")
        check(want in o, f'{mode}: disegno {want}')
        await p2.evaluate(f"__sim.btn['{key}']=true"); await p2.wait_for_timeout(300)
        check(await p2.evaluate("document.querySelector('#padView [data-k=south]').classList.contains('on')"), f'{mode}: tasto in basso acceso')
        await p2.close()
    return pg


SCENARI = {
    'ds4': sc_ds4_tests, 'ds4calib': sc_ds4_calib, 'ds4target': sc_ds4_target, 'ds4guard': sc_ds4_guard, 'ds4repair': sc_ds4_repair, 'ds5': sc_ds5, 'edge': sc_edge,
    'switch': sc_switch, 'xbox': sc_xbox, 'wizard': sc_wizard, 'diag': sc_diag, 'update': sc_update,
    'pad': sc_pad,
}


async def main(names):
    exe = os.environ.get('CHROME_PATH')
    failed = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=exe or None, args=['--no-sandbox'])
        for n in names:
            print(f'\n▶ {n}')
            t0 = time.time(); pg = None
            try:
                pg = await SCENARI[n](b)
                if pg and pg.errors:
                    raise Fail('errori JavaScript nella pagina: ' + '; '.join(pg.errors[:3]))
                print(f'  OK ({time.time() - t0:.0f} s)')
            except Exception as e:
                failed.append(n)
                print('  ✗ FALLITO:', e)
                if not isinstance(e, Fail):
                    traceback.print_exc()
                try:
                    pages = [pg for c in b.contexts for pg in c.pages]
                    if pages:
                        await pages[-1].screenshot(path=os.path.join(OUT, f'{n}.png'), full_page=True)
                except Exception:
                    pass
            finally:
                for c in list(b.contexts):
                    await c.close()
        await b.close()
    print('\n' + ('TUTTI I TEST SUPERATI' if not failed else 'TEST FALLITI: ' + ', '.join(failed)))
    return 1 if failed else 0


if __name__ == '__main__':
    sel = sys.argv[1:] or list(SCENARI)
    bad = [s for s in sel if s not in SCENARI]
    if bad:
        sys.exit('scenari sconosciuti: ' + ', '.join(bad) + ' (disponibili: ' + ', '.join(SCENARI) + ')')
    sys.exit(asyncio.run(main(sel)))
