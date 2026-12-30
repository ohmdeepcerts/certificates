const CACHE = 'ohm-certs-v275';
const PAGE = '/certificates/index.html';

// Every file of the build. deploy.ps1 writes this list, so do not edit it by hand.
const FILES = [
  // build-files:start
  // page 1AF4C8FCD605
  'assets/assistant-api-YuggiW1n.js',
  'assets/assistant-XA3irihL.js',
  'assets/cert-el-DJ42J-AY.js',
  'assets/cert-gas-CVP8_nQL.js',
  'assets/cert-pat-Df8XUw2p.js',
  'assets/cormorant-garamond-600-CAWa_IDr.ttf',
  'assets/cormorant-garamond-700-HBwW-Pn8.ttf',
  'assets/cormorant-garamond-latin-CUoBjw-S.woff2',
  'assets/cormorant-garamond-latin-ext-ltf1AbuM.woff2',
  'assets/csv-DE1GUDKI.js',
  'assets/dashboard-CBzWW-Gf.js',
  'assets/directory-DuoLi0YM.js',
  'assets/dm-sans-latin-ext-BOFOeGcA.woff2',
  'assets/dm-sans-latin-Xz1IZZA0.woff2',
  'assets/dompdf.min-Q8QwqLnC.js',
  'assets/email-Bdg0BSBi.js',
  'assets/email-DchQPU2a.js',
  'assets/email-DVQPz_Gr.js',
  'assets/engineers-D7fmT8ka.js',
  'assets/fa-regular-400-OOsPf1xj.woff2',
  'assets/fa-solid-900-DAI24fNt.woff2',
  'assets/html2canvas-1.4.1.min.js',
  'assets/index-Db_5XypG.js',
  'assets/index-dv_IJ02P.js',
  'assets/index-Ha6I5-CD.css',
  'assets/inter-400-C0Y2HmUy.ttf',
  'assets/inter-600-BKSodWzs.ttf',
  'assets/inter-700-DY8mplbi.ttf',
  'assets/inter-900-BP9--NUV.ttf',
  'assets/inter-latin-B-_oQOMI.woff2',
  'assets/inter-latin-ext-D1UEuuI2.woff2',
  'assets/jetbrains-mono-latin-6fWv1k7M.woff2',
  'assets/jetbrains-mono-latin-ext-DIC32ArD.woff2',
  'assets/jspdf-2.5.1.umd.min.js',
  'assets/manager-DWhXLuL4.js',
  'assets/pdf.min-Bvwe9Icg.mjs',
  'assets/pdf.worker.min-BodjxHui.mjs',
  'assets/pdf-DIqmflIT.js',
  'assets/plan-bridge-CCkZKyHl.js',
  'assets/plan-dir-ss-uWefm.js',
  'assets/plan-settings-CUu33nfz.js',
  'assets/scan-BbUakG6-.js',
  'assets/signatures-Cl5VPqRU.js',
  'assets/staff-tql4UAX4.js',
  'assets/store-BATBM0zk.js',
  'assets/supabase-7KcKRj6y.js',
  'assets/templateChoice-DbSA5w8U.js',
  'assets/wizard-CTZwk5d_.js',
  'assets/wizard-Db2qZM_m.js',
  'assets/wizard-fXFuu7YD.js',
  // build-files:end
];

// Saves the whole build, so the app opens with no signal straight after an install or an update.
// A file's name changes when its content does, so one saved before is not downloaded again, and an
// attempt cut short by a weak signal carries on from there next time.
async function saveBuild() {
  const cache = await caches.open(CACHE);
  const results = await Promise.allSettled(FILES.map(async file => {
    if (await cache.match(file)) return;
    const response = await caches.match(file) || await fetch(file);
    if (!response.ok) throw new Error(file + ': ' + response.status);
    await cache.put(file, response);
  }));
  const failed = results.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;

  // The page goes in last, so a saved page never asks for a file that was not saved
  const page = await fetch(PAGE, { cache: 'reload' });
  if (!page.ok) throw new Error(PAGE + ': ' + page.status);
  // For a while after a release the previous page can still be handed out: try again later
  const named = (await page.clone().text()).matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g);
  if ([...named].some(m => !FILES.includes(m[1]))) throw new Error('the page is from another build');
  await cache.put(PAGE, page);
}

// If something cannot be saved the install fails: the build already on the device stays in charge,
// and the browser tries again at its next update check.
self.addEventListener('install', e => {
  e.waitUntil(saveBuild());
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Navigation — network first so index.html is always fresh; the saved page is the offline fallback.
  // Only saveBuild writes the saved page, so it always matches the saved files.
  if (e.request.mode === 'navigate') {
    // no-store: GitHub Pages' 10-minute HTTP cache would otherwise serve the previous build
    const live = fetch(PAGE, { cache: 'no-store' });
    const saved = () => caches.open(CACHE).then(c => c.match(PAGE));
    e.respondWith(live.catch(saved));
    // The saved build can go (the device freeing space, or an older version's Refresh button): save it again
    e.waitUntil(live.then(async r => { if (r.ok && !await saved()) await saveBuild(); }).catch(() => {}));
    return;
  }

  // App assets — saved at install; anything else under assets/ is kept on first fetch
  if (url.pathname.startsWith('/certificates/assets/')) {
    e.respondWith(
      caches.open(CACHE).then(async cache => {
        const cached = await cache.match(e.request);
        if (cached) return cached;
        try {
          const response = await fetch(e.request);
          if (response.ok) cache.put(e.request, response.clone());
          return response;
        } catch {
          return new Response('Offline', { status: 503 });
        }
      })
    );
    return;
  }

  // Favicon / manifest / sw itself — network with cache fallback
  if (url.pathname.startsWith('/certificates/') && !url.pathname.includes('supabase')) {
    e.respondWith(
      fetch(e.request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();   // taken now: once the page starts reading the response it cannot be cloned
            caches.open(CACHE).then(c => c.put(e.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(e.request))
    );
  }
});
