/**
 * Service worker di ZEFIRO Studio Manager: fa aprire il gestionale anche senza rete.
 * - I file dell'app (HTML, CSS, JS, icone) vengono salvati sul dispositivo.
 * - Con la rete si scarica sempre la versione nuova (prima la rete, poi la copia):
 *   ogni push su GitHub arriva subito, senza dover svuotare la cache.
 * - Le chiamate a Supabase NON passano da qui: la copia offline dei dati
 *   la gestisce js/core/api.js.
 * Quando aggiungi un file all'app, aggiungilo anche a APP_FILES e aumenta VERSION.
 */

const VERSION = 'v33';
const CACHE = `zefiro-app-${VERSION}`;

const APP_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'assets/css/tokens.css', 'assets/css/base.css', 'assets/css/layout.css', 'assets/css/sidebar.css', 'assets/css/components.css',
  'assets/css/views.css', 'assets/css/auth.css', 'assets/css/crm.css', 'assets/css/quotes.css', 'assets/css/motion.css', 'assets/css/premium.css',
  'assets/fonts/inter-var.woff2',
  'assets/img/favicon.svg', 'assets/img/favicon-32.png', 'assets/img/apple-touch-icon.png',
  'assets/img/app/icon-192.png', 'assets/img/app/icon-512.png', 'assets/img/app/icon-maskable-512.png',
  'assets/img/brand/zefiro-simbolo-scuro.svg', 'assets/img/brand/zefiro-simbolo.svg', 'assets/img/brand/zefiro-simbolo-trasparente.svg',
  'assets/img/brand/zefiro-logo-scuro.svg', 'assets/img/brand/zefiro-logo-chiaro.svg',
  'js/app.js',
  'js/components/attachments.js', 'js/components/close-fx.js', 'js/components/complete-fx.js', 'js/components/contact.js', 'js/components/empty-state.js', 'js/components/form-dialog.js', 'js/components/icons.js',
  'js/components/modal.js', 'js/components/motto.js', 'js/components/offline-bar.js', 'js/components/sidebar.js', 'js/components/splash.js',
  'js/components/toast.js', 'js/components/topbar.js',
  'js/config/auth.js', 'js/config/crm.js', 'js/config/domain.js', 'js/config/modules.js',
  'js/core/api.js', 'js/core/auth.js', 'js/core/database.js', 'js/core/preferences.js', 'js/core/realtime.js', 'js/core/router.js',
  'js/core/state.js', 'js/core/storage.js', 'js/core/view-manager.js',
  'js/services/activity-service.js', 'js/services/crm-service.js', 'js/services/dashboard-service.js',
  'js/services/priority-service.js', 'js/services/settings-service.js', 'js/services/incassi-service.js',
  'js/utils/autocaps.js', 'js/utils/dom.js', 'js/utils/format.js', 'js/utils/motion.js',
  'js/views/archive.js', 'js/views/calendar.js', 'js/views/clients.js', 'js/views/crm-ui.js', 'js/views/dashboard.js',
  'js/views/notes.js', 'js/views/projects.js', 'js/views/prospects.js', 'js/views/quotes.js', 'js/views/incassi-panel.js', 'js/views/reminders.js', 'js/views/requests.js',
  'js/views/settings.js', 'js/views/tasks.js', 'js/views/timeline.js', 'js/views/upcoming.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // un file mancante non deve bloccare tutto
    await Promise.all(APP_FILES.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('zefiro-app-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase e altri: niente
  // video (richieste a pezzi "Range" di Safari): direttamente dalla rete, senza copia
  if (url.pathname.includes('/assets/video/') || request.headers.has('range')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // no-cache: chiede sempre al server se il file è cambiato (GitHub Pages
      // altrimenti tiene i file nella cache del browser per 10 minuti)
      const fresh = request.mode === 'navigate'
        ? await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
        : await fetch(request, { cache: 'no-cache' });
      if (fresh.ok && fresh.type === 'basic') cache.put(request, fresh.clone());
      return fresh;
    } catch {
      const copy = await cache.match(request, { ignoreSearch: true });
      if (copy) return copy;
      if (request.mode === 'navigate') {
        const page = await cache.match('index.html');
        if (page) return page;
      }
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  })());
});
