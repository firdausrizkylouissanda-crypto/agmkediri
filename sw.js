const CACHE_NAME = 'agm-pwa-v3.30';
const ASSET_V = '3.30';
const STATIC_ASSETS = [
    './',
    './index.html',
    './invoice.html',
    './manifest.json',
    './assets/logo.png',
    `./css/tailwind.css?v=${ASSET_V}`,
    `./css/style.css?v=${ASSET_V}`,
    `./cores/config.js?v=${ASSET_V}`,
    `./cores/supabase-db.js?v=${ASSET_V}`,
    `./cores/auth.js?v=${ASSET_V}`,
    `./modules/billing-engine.js?v=${ASSET_V}`,
    `./modules/dashboard.js?v=${ASSET_V}`,
    `./modules/customers.js?v=${ASSET_V}`,
    `./modules/maps.js?v=${ASSET_V}`,
    `./modules/marketing.js?v=${ASSET_V}`,
    `./modules/promo.js?v=${ASSET_V}`,
    `./modules/analytics.js?v=${ASSET_V}`,
    `./modules/transaksi.js?v=${ASSET_V}`,
    `./modules/master.js?v=${ASSET_V}`,
    `./modules/export.js?v=${ASSET_V}`
];

const TRUSTED_CDN_HOSTS = [
    'cdnjs.cloudflare.com',
    'cdn.jsdelivr.net',
    'fonts.googleapis.com',
    'fonts.gstatic.com'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

function staleWhileRevalidate(req) {
    return caches.match(req).then((cached) => {
        const fetchPromise = fetch(req)
            .then((res) => {
                if (res && (res.status === 200 || res.type === 'opaque')) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
                }
                return res;
            })
            .catch(() => cached);
        return cached || fetchPromise;
    });
}

function networkFirstWithTimeout(req, timeoutMs = 2500) {
    return new Promise((resolve) => {
        let settled = false;
        const done = (res) => {
            if (!settled) {
                settled = true;
                resolve(res);
            }
        };
        const timer = setTimeout(() => {
            caches.match(req).then((cached) => { if (cached) done(cached); });
        }, timeoutMs);

        fetch(req)
            .then((res) => {
                clearTimeout(timer);
                if (res && res.status === 200) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
                }
                done(res);
            })
            .catch(() => {
                clearTimeout(timer);
                caches.match(req).then((cached) => done(cached));
            });
    });
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = req.url;
    // Jangan pernah cache API/Storage Supabase, Fonnte, atau tile peta
    if (url.includes('supabase.co') || url.includes('fonnte.com') || url.includes('google.com/vt')) {
        return;
    }

    const isSameOrigin = url.startsWith(self.location.origin);
    const isTrustedCdn = TRUSTED_CDN_HOSTS.some((host) => url.includes(host));

    if (!isSameOrigin && !isTrustedCdn) return;

    // HTML, JS & CSS lokal: Network-First agar versi HTML & JS/CSS selalu sinkron setelah deploy (fallback cache jika offline/lambat)
    const cleanPath = url.split('?')[0].split('#')[0];
    if (isSameOrigin && (
        req.mode === 'navigate' ||
        cleanPath.endsWith('/') ||
        cleanPath.endsWith('.html') ||
        cleanPath.endsWith('.js') ||
        cleanPath.endsWith('.css')
    )) {
        event.respondWith(networkFirstWithTimeout(req, 2500));
        return;
    }

    // Stale-While-Revalidate khusus gambar lokal, manifest & library CDN agar tetap instan
    event.respondWith(staleWhileRevalidate(req));
});