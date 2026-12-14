'use strict';
/* ============================ TEMA ============================ */
const THEME_PRESETS = [
  ['Viola', '#9D7CF7'], ['Indaco', '#6F7BF7'], ['Blu', '#4C9BFF'], ['Ciano', '#3EC6E0'], ['Verde', '#3DD68C'],
  ['Lime', '#A8D63D'], ['Ambra', '#F2B233'], ['Arancio', '#FF8A3D'], ['Rosso', '#FF5D6C'], ['Rosa', '#F772C6'],
];
const Theme = {
  DEF: '#9D7CF7',
  st: { acc: '#9D7CF7', bg: true, anim: true },
  load() { try { const t = JSON.parse(localStorage.getItem('totortool.theme') || 'null'); if (t) Object.assign(this.st, t); } catch (e) { } this.apply(); },
  save() { try { localStorage.setItem('totortool.theme', JSON.stringify(this.st)); } catch (e) { } },
  rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; },
  hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
    return [h, s * 100, l * 100];
  },
  apply() {
    const acc = /^#[0-9a-f]{6}$/i.test(this.st.acc) ? this.st.acc : this.DEF;
    const [r, g, b] = this.rgb(acc), [h, s, l] = this.hsl(r, g, b);
    const H = d => ((h + d) % 360 + 360) % 360, S = Math.min(s, 85);
    const c = (hh, ss, ll, a) => a == null ? `hsl(${hh.toFixed(1)} ${ss.toFixed(1)}% ${ll.toFixed(1)}%)` : `hsl(${hh.toFixed(1)} ${ss.toFixed(1)}% ${ll.toFixed(1)}% / ${a})`;
    const gs = Math.min(s, 16) * (s < 8 ? 0.5 : 1); // saturazione dei grigi
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const V = {
      '--y': acc, '--y2': c(h, s, Math.min(90, l + 12)), '--y3': c(h, Math.min(s, 80), Math.max(28, l - 18)),
      '--ydark': c(h, 45, 10), '--on-acc': lum > 0.5 ? c(h, 45, 10) : '#FFFFFF', '--acc-rgb': `${r},${g},${b}`,
      '--band': c(h, Math.min(S, 78), 40), '--band2': c(H(16), Math.min(S, 78), 45), '--bandline': c(h, Math.min(S, 70), 27),
      '--body': c(h, gs, 14.5), '--deep': c(h, gs * 1.1, 11.5), '--surf': c(h, gs, 18.5), '--raised': c(h, gs * 0.9, 22.5), '--hover': c(h, gs * 0.9, 26.5),
      '--line': c(h, gs * 0.85, 25.5), '--line2': c(h, gs * 0.8, 32.5), '--chip': c(h, gs * 1.05, 16.2), '--screen': c(h, gs * 1.3, 9.5), '--screen-edge': c(h, gs * 1.4, 5.5),
      '--tx': c(h, Math.min(s, 30), 94), '--tx2': c(h, gs * 0.7, 72), '--tx3': c(h, gs * 0.55, 56),
      '--lcd': c(h, Math.min(s, 55), 10.5), '--lcd2': c(h, Math.min(s, 50), 18.5), '--ink': c(h, Math.min(100, s + 15), 92),
      '--anom': c(H(180), 80, 62), '--restpt': c(H(40), 85, 78),
      '--blob1': c(h, s, Math.max(55, l), .20), '--blob2': c(H(-25), s, 62, .14), '--blob3': c(H(30), s, 66, .13),
    };
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(V)) root.setProperty(k, v);
    Object.assign(PAL, { acc, teal: acc, accRgb: `${r},${g},${b}`, screen: c(h, gs * 1.3, 9.5), grid: c(h, gs * 0.9, 20), grid2: c(h, gs * 0.9, 16), ring: c(h, gs * 1.2, 42), cell: c(h, gs * 1.05, 16.2), text: c(h, Math.min(s, 30), 94), dim: c(h, gs * 0.55, 56), anom: c(H(180), 80, 62), blue: c(H(40), 85, 78) });
    document.body && document.body.classList.toggle('nobg', !this.st.bg);
    document.body && document.body.classList.toggle('noanim', !this.st.anim);
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = V['--band'];
    this.renderUI();
  },
  set(k, v) { this.st[k] = v; this.save(); this.apply(); },
  initUI() {
    const box = document.getElementById('swatches'); if (!box) return;
    box.innerHTML = '';
    for (const [n, hex] of THEME_PRESETS) {
      const b = document.createElement('button'); b.className = 'sw'; b.style.background = hex; b.title = n; b.dataset.hex = hex;
      b.innerHTML = `<span>${n}</span>`; b.onclick = () => this.set('acc', hex); box.append(b);
    }
    const cu = document.getElementById('accCustom'); cu.oninput = e => this.set('acc', e.target.value.toUpperCase());
    document.getElementById('accReset').onclick = () => this.set('acc', this.DEF);
    document.getElementById('bgOn').onchange = e => this.set('bg', e.target.checked);
    document.getElementById('bgAnim').onchange = e => this.set('anim', e.target.checked);
    this.renderUI();
  },
  renderUI() {
    document.querySelectorAll('.sw').forEach(b => b.classList.toggle('act', b.dataset.hex.toUpperCase() === this.st.acc.toUpperCase()));
    const cu = document.getElementById('accCustom'); if (cu) cu.value = this.st.acc;
    const a = document.getElementById('bgOn'), b = document.getElementById('bgAnim'); if (a) a.checked = this.st.bg; if (b) { b.checked = this.st.anim; b.disabled = !this.st.bg; }
    const p = document.getElementById('prevLcd'); if (p && window.lcdVal) p.innerHTML = lcdVal('12.34') + '<span class="u">Hz</span>';
  }
};
