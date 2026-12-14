#!/usr/bin/env python3
"""Assembla TotorTool in un unico index.html (font incorporati) e genera sw.js e changelog.json.
Le novità di ogni rilascio si scrivono in src/changelog.json (campo rel crescente).
Uso:  python3 build.py        -> scrive index.html e sw.js nella cartella del repository
Ogni build ha una versione nuova: chi ha il sito aperto vede il banner "Nuova versione disponibile"."""
import base64, glob, hashlib, json, os
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC, FONTS = os.path.join(ROOT, 'src'), os.path.join(ROOT, 'fonts')

def b64(name):
    with open(os.path.join(FONTS, name), 'rb') as f:
        return base64.b64encode(f.read()).decode()

def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()

faces = ''
for w in (400, 600, 700, 800):
    faces += ("@font-face{font-family:'Barlow SC';font-weight:%d;font-style:normal;font-display:swap;"
              "src:url(data:font/woff2;base64,%s) format('woff2')}\n" % (w, b64('barlow-semi-condensed-latin-%d-normal.woff2' % w)))
faces += ("@font-face{font-family:'DSEG7';font-weight:700;font-style:normal;"
          "src:url(data:font/woff2;base64,%s) format('woff2')}\n" % b64('DSEG7Classic-Bold.woff2'))
faces += '/* Font: Barlow Semi Condensed (The Barlow Project Authors, OFL 1.1) · DSEG7 Classic (keshikan, OFL 1.1) */\n'

css = faces + read(os.path.join(SRC, 'style.css'))
body = read(os.path.join(SRC, 'body.html'))
js = '\n'.join(read(p) for p in sorted(glob.glob(os.path.join(SRC, '0*.js'))))

changelog = json.loads(read(os.path.join(SRC, 'changelog.json')))
changelog.sort(key=lambda e: -e['rel'])
latest = changelog[0]
changelog_js = json.dumps(changelog, ensure_ascii=False)
# versione deterministica: data dell'ultima voce del changelog + impronta del contenuto
digest = hashlib.sha1((css + body + js + changelog_js).encode()).hexdigest()[:7]
version = latest['date'].replace('-', '.') + '-' + digest
js = js.replace('__VERSION__', version).replace('__RELEASE__', str(latest['rel'])).replace('__CHANGELOG__', changelog_js)

html = f'''<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#5B2FD0">
<meta name="description" content="TotorTool: test e calibrazione dei controller da browser (DualShock 4, DualSense, Switch Pro, Joy-Con, Xbox).">
<title>TotorTool – Collaudo e calibrazione controller</title>
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-192.png">
<style>
{css}</style></head><body>
{body}
<script>
{js}
</script></body></html>'''

with open(os.path.join(ROOT, 'index.html'), 'w', encoding='utf-8') as f:
    f.write(html)
with open(os.path.join(ROOT, 'changelog.json'), 'w', encoding='utf-8') as f:
    json.dump(changelog, f, ensure_ascii=False, indent=1)
with open(os.path.join(ROOT, 'sw.js'), 'w', encoding='utf-8') as f:
    f.write(read(os.path.join(SRC, 'sw.js')).replace('__VERSION__', version))
print('TotorTool', version, '->', len(html) // 1024, 'KB')
