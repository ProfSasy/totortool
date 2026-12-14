/* ============================ AGGIORNAMENTI ============================ */
const APP_VERSION = '__VERSION__';
const Updates = {
  init() {
    const v = document.getElementById('appVer'); if (v) v.textContent = APP_VERSION;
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
  show(worker) {
    const bar = document.getElementById('updBar'); if (!bar) return;
    bar.classList.add('on');
    document.getElementById('updGo').onclick = () => {
      if (Calib.dirty && !confirm('Hai una calibrazione non salvata. Aggiornando la pagina la perdi (il controller resta com’era prima). Aggiornare comunque?')) return;
      worker.postMessage('skipWaiting');
    };
    document.getElementById('updLater').onclick = () => bar.classList.remove('on');
  }
};
document.addEventListener('DOMContentLoaded', () => Updates.init());
