'use strict'
const root = new URL('./', self.registration.scope)
const storage = 'hidden-rooms-escape:' + root.pathname
const resources = ['manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png']
  .map(name => new URL(name, root).href)

// Заменяем единственную локальную копию только после загрузки целой сборки.
async function getGame(cache, version) {
  const url = new URL(root)
  url.searchParams.set('v', version)
  const response = await fetch(url, {cache:'no-store'})
  if (!response.ok || response.redirected) throw Error('Game unavailable')
  const text = await response.clone().text()
  if (!text.includes('<meta name="game-build" content="' + version + '">') ||
      !text.includes('</body></html>')) throw Error('Incomplete build')
  await cache.put(root.href, response.clone())
  return response
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(storage)
    await cache.addAll(resources.map(url => new Request(url, {cache:'reload'})))
    await getGame(cache, '516fa6a9')
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

async function openGame(request) {
  const cache = await caches.open(storage)
  const saved = await cache.match(root.href)
  try {
    // При повторном запуске достаточно получить маленький файл с номером сборки.
    let version = new URL(request.url).searchParams.get('v')
    // Проверка версии уже выполняется после запуска. При обычном открытии
    // не задерживаем первый кадр из-за медленной сети или отсутствия связи.
    if (!version && saved) return saved
    if (!version) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 2600)
      try {
        const response = await fetch(new URL('version.json?t=' + Date.now(), root),
          {cache:'no-store', signal:controller.signal})
        if (!response.ok) throw Error('Version unavailable')
        version = (await response.json()).build
      } finally {
        clearTimeout(timer)
      }
    }
    if (!/^[0-9a-f]{8}$/.test(version)) throw Error('Invalid version')
    if (saved && new URL(saved.url).searchParams.get('v') === version) return saved
    return await getGame(cache, version)
  } catch {
    return saved || fetch(request)
  }
}

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== root.origin) return
  if (request.mode === 'navigate' &&
      (url.pathname === root.pathname || url.pathname === root.pathname + 'index.html')) {
    event.respondWith(openGame(request))
  } else if (resources.includes(url.origin+url.pathname) &&
             (!url.search || url.search==='?i=7d29e80f15')) {
    // У Safari адрес рисунка меняется, в автономном хранилище остаётся одна копия.
    event.respondWith(caches.open(storage).then(async cache =>
      await cache.match(url.origin+url.pathname) || fetch(request)))
  }
})
