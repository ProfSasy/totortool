/* ============================ AGGIORNAMENTI ============================ */
const APP_VERSION = '__VERSION__';
const APP_RELEASE = __RELEASE__;
const CHANGELOG = __CHANGELOG__;
const Updates = {
  init() {
    const v = document.getElementById('appVer'); if (v) v.textContent = APP_VERSION;
    this.renderNews();
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadController || reloading) return; reloading = true; location.reload(); });
    navigator.serviceWorker.register('sw.js').then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) this.show(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing; if (!w) return;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) this.show(w); });
      });
      setInterval(() => reg.update().catch(() => { }), 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => { }); });
    }).catch(e => console.warn('service worker', e));
  },
  newsHtml(list) {
    return list.map(e => `<div class="news"><b>${esc(e.title)}</b> <span class="dim">${esc(new Date(e.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }))}</span><ul>${e.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
  },
  renderNews() { const n = document.getElementById('newsList'); if (n) n.innerHTML = this.newsHtml(CHANGELOG); },
  async show(worker) {
    const bar = document.getElementById('updBar'); if (!bar) return;
    bar.classList.add('on');
    try { // novità della versione nuova rispetto a quella aperta
      const r = await fetch('changelog.json?t=' + Date.now(), { cache: 'no-store' });
      const list = (await r.json()).filter(e => e.rel > APP_RELEASE);
      if (list.length) { const box = document.getElementById('updNews'); box.innerHTML = this.newsHtml(list.slice(0, 3)); box.style.display = ''; }
    } catch (e) { }
    document.getElementById('updGo').onclick = () => {
      if (Calib.dirty && !confirm('Hai una calibrazione non salvata. Aggiornando la pagina la perdi (il controller resta com’era prima). Aggiornare comunque?')) return;
      worker.postMessage('skipWaiting');
    };
    document.getElementById('updLater').onclick = () => bar.classList.remove('on');
  }
};
document.addEventListener('DOMContentLoaded', () => Updates.init());
