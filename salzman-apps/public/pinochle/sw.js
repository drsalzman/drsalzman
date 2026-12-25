// The version of the cache.
const version = 'v0.1';

// The name of the cache
const cachePrefix = 'pinochle-';
const cacheName = `${cachePrefix}${version}`;

// The static resources that the app needs to function.
const appStaticResources = [
    './', 'index.html', 'pinochle.webmanifest', 'scripts.js', 'styles.css', 
    '../shared/auth.js', '../shared/network.js', '../shared/vendor.js',
    'cards/ac.svg', 'cards/ad.svg', 'cards/ah.svg', 'cards/as.svg', 'cards/gb.svg', 'cards/jc.svg', 
    'cards/jd.svg', 'cards/jh.svg', 'cards/js.svg', 'cards/kc.svg', 'cards/kd.svg', 'cards/kh.svg', 
    'cards/ks.svg', 'cards/qc.svg', 'cards/qd.svg', 'cards/qh.svg', 'cards/qs.svg', 'cards/tc.svg', 
    'cards/td.svg', 'cards/th.svg', 'cards/ts.svg',
    'icons/any.png', 'icons/any.svg', 'icons/checked.svg', 'icons/close.svg', 'icons/help.svg', 
    'icons/human.svg', 'icons/maskable.png', 'icons/robot.svg', 'icons/unchecked.svg', 
    'ranks/ace.svg', 'ranks/jack.svg', 'ranks/king.svg', 'ranks/queen.svg', 'ranks/ten.svg',
    'screens/bidpage.png', 'screens/handpage.png', 'screens/joinpage.png', 'screens/loadpage.png', 
    'screens/narrow.png', 'screens/playpage.png', 'screens/startpage.png', 'screens/tosspage.png', 
    'screens/trumppage.png', 'screens/wide.png',
    'suits/club.svg', 'suits/diamond.svg', 'suits/heart.svg', 'suits/spade.svg'
];

// On install, cache the static resources
self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        (async () => {
            const cache = await caches.open(cacheName);
            await Promise.all(
                appStaticResources.map(async (url) => {
                    const response = await fetch(url, { cache: 'reload' });
                    if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
                    await cache.put(url, response);
                })
            );
        })()
    );
});

// On activate, delete only old pinochle-* caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const names = await caches.keys();
            await Promise.all(
                names
                    .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
                    .map((name) => caches.delete(name))
            );
            await clients.claim();
        })()
    );
});

// On fetch, intercept server request and respond with cached response, if any
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    if (new URL(event.request.url).origin !== self.location.origin) return;
    event.respondWith(
        (async () => {
            const cache = await caches.open(cacheName);
            const cachedResponse = await cache.match(event.request);
            return cachedResponse || fetch(event.request);
        })()
    );
});