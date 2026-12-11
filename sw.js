const CACHE_NAME = 'agm-pwa-v3.22';
const STATIC_ASSETS = [
    './',
    './index.html',
    './invoice.html',
    './manifest.json',
    './assets/logo.png',
    './css/tailwind.css',
    './css/style.css',
    './cores/config.js',
    './cores/supabase-db.js',
    './cores/auth.js',
    './modules/billing-engine.js',
    './modules/dashboard.js',
    './modules/customers.js',
    './modules/maps.js',
    './modules/marketing.js',
    './modules/analytics.js',
    './modules/transaksi.js',
    './modules/master.js',
    './modules/export.js'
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

    // Navigasi HTML: Network-First dengan batas tunggu cepat 2,5 detik (langsung fallback cache saat sinyal lambat)
    if (req.mode === 'navigate' || url.endsWith('.html') || url.endsWith('/')) {
        event.respondWith(networkFirstWithTimeout(req, 2500));
        return;
    }

    // Stale-While-Revalidate untuk seluruh aset statis lokal (.js, .css, .png) & CDN agar langsung instan dari cache
    event.respondWith(staleWhileRevalidate(req));
});