'use strict'
const root = new URL('./', self.registration.scope)
const storage = 'hidden-rooms-escape:' + root.pathname
const chapter = new URL('bindery/index.html?chapter=87e8f7b36058',root).href
const chapterPath = new URL(chapter).pathname
function chapterURL(url) {
  return url.origin===root.origin && url.pathname===chapterPath && /^\?chapter=[a-f0-9]{12}$/.test(url.search)
}
// Only entries written by this game, and only when there is no other
// document that could still request an earlier chapter. Keep a rollback.
async function pruneChapters(cache){
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  const open=clients.filter(client=>client.url.startsWith(root.href))
  if(open.length>1)return
  const keep=new Set([chapter,...open.map(c=>c.url)])
  const versions=(await cache.keys()).filter(q=>chapterURL(new URL(q.url))&&q.url!==chapter)
  if(versions.length)keep.add(versions[versions.length-1].url)
  for(const key of versions)if(!keep.has(key.url))await cache.delete(key)
}
let download
// The large room is separate from the shell so the previous worker can still
// update the shell without trying to decode both bundles into a single string.
async function getChapter(cache) {
  const saved = await cache.match(chapter)
  if (saved) return saved
  if (!download) download = (async () => {
    const r = await fetch(chapter,{cache:'no-store'})
    if (!r.ok || r.redirected) throw Error('Chapter unavailable')
    const bytes = await r.arrayBuffer()
    if (bytes.byteLength !== 50723058) throw Error('Chapter truncated')
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
    if (Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('') !== '87e8f7b36058131e29fe377e9862d3bcc35d5a5f6a4d9f1579b81d8cda161e78') throw Error('Wrong chapter')
    await cache.put(chapter,new Response(bytes,{headers:{'Content-Type':'text/html; charset=utf-8'}}))
  })().finally(()=>{download=null})
  await download
  return cache.match(chapter)
}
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
  // A future shell can be displayed online while its own worker verifies
  // both documents. Don't replace the offline pair with half of a release.
  if(version==='c7ab8922')await cache.put(root.href, response.clone())
  return response
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(storage)
    await cache.addAll(resources.map(url => new Request(url, {cache:'reload'})))
    await getChapter(cache)
    await getGame(cache, 'c7ab8922')
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => event.waitUntil((async()=>{
  await self.clients.claim()
  try{await pruneChapters(await caches.open(storage))}catch{}
})()))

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
  if (url.href===chapter) {
    event.respondWith(caches.open(storage).then(getChapter).catch(()=>fetch(request)))
  } else if (chapterURL(url)) {
    // An already open tab can outlive a controller change. Never mix the
    // old host with a newer chapter when the matching copy is in its cache.
    event.respondWith(caches.open(storage).then(async cache=>await cache.match(request)||fetch(request)))
  } else if (request.mode === 'navigate' &&
      (url.pathname === root.pathname || url.pathname === root.pathname + 'index.html')) {
    event.respondWith(openGame(request))
  } else if (resources.includes(url.origin+url.pathname) &&
             (!url.search || url.search==='?i=7d29e80f15')) {
    // У Safari адрес рисунка меняется, в автономном хранилище остаётся одна копия.
    event.respondWith(caches.open(storage).then(async cache =>
      await cache.match(url.origin+url.pathname) || fetch(request)))
  }
})
