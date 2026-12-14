'use strict';
/* ============================ UTIL ============================ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hx = (n, w = 2) => (n >>> 0).toString(16).padStart(w, '0').toUpperCase();
const pct = (v, d = 1) => (v * 100).toFixed(d) + '%';
const f3 = v => (v >= 0 ? '+' : '') + v.toFixed(3);
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
const std = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
const now = () => performance.now();
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}

const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (const b of bytes) c = CRC_T[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function toast(msg, type = 'info', ms = 4200) {
  if (typeof Diag !== 'undefined') Diag.ui('[' + type + '] ' + msg);
  const t = h('div', { class: 'toast ' + type, html: msg });
  $('#toasts').append(t);
  setTimeout(() => t.remove(), ms);
}
function download(name, text, mime = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: mime })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const store = {
  get(k, d = null) { try { const v = localStorage.getItem('totortool.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('totortool.' + k, JSON.stringify(v)); } catch (e) { } }
};
function withTimeout(p, ms, label) {
  if (!ms) return p;
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(label + ': nessuna risposta')), ms); })]).finally(() => clearTimeout(t));
}
const VTXT = { ok: 'OK', warn: 'Attenzione', fail: 'Guasto', info: 'Info', none: 'Da testare' };
function verdictEl(v, txt) { return `<span class="verdict ${v}"><i></i>${esc(txt || VTXT[v] || v)}</span>`; }
function setVerdict(el, v, txt) {
  if (typeof el === 'string') el = $(el);
  if (!el) return;
  el.className = 'verdict ' + v; el.innerHTML = '<i></i>' + esc(txt || VTXT[v] || v);
}
/* colori degli schermi grafici (devono restare allineati al CSS) */
const PAL = { accRgb: '157,124,247', screen: '#17141F', grid: '#2D2939', grid2: '#24202F', ring: '#625A7C', ok: '#45D17D', warn: '#FFB020', fail: '#FF5A4E', acc: '#9D7CF7', blue: '#8FC8FF', teal: '#9D7CF7', anom: '#5CCFE6', text: '#EEEBF5', dim: '#857E97', cell: '#25212F' };
const FONT = '"Barlow SC", "Barlow Semi Condensed", sans-serif';
/* valore numerico → cifre a 7 segmenti con segmenti spenti in trasparenza */
function lcdVal(v) {
  const s = String(v ?? '—').trim();
  const m = s.match(/^([+\-−]?\d+(?:[.,]\d+)?)\s*(%|Hz|ms|°\/s|g|V|s)?$/);
  if (!m) return `<span class="txt">${esc(s)}</span>`;
  const num = m[1].replace(',', '.').replace('−', '-').replace('+', '');
  const ghost = num.replace(/[0-9\-]/g, '8');
  return `<span class="lcdn"><span class="g">${ghost}</span><span class="v">${num}</span></span>${m[2] ? `<span class="u">${esc(m[2])}</span>` : ''}`;
}
function statBoxes(el, items) {
  el.innerHTML = items.map(([k, v, cls]) => `<div class="stat${cls ? ' is-' + cls : ''}"><b>${lcdVal(v)}</b><span>${k}</span></div>`).join('');
}
