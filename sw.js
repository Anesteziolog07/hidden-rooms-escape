'use strict'
const root = new URL('./', self.registration.scope)
const storage = 'hidden-rooms-escape:' + root.pathname
const build = 'b9d3c279'
const shell = {bytes:23588546, sha:'6d54e6044746cb29546bb7bdae3a8072d8062398022da733b424d5738d9dcdcc'}
const iconQuery = '?i=fba9249f6b'
const chapters = [
  {ref:'alley/index.html?chapter=22034cc73b25', bytes:27258536, sha:'22034cc73b25ac78ba1faa82ae10b17aa32ef6f629194a226f47314a15fc4544'},
  {ref:'bindery/index.html?chapter=6212ec7eafa7', bytes:50728765, sha:'6212ec7eafa706e3b88f676106908c7098746a33be1c2c4d5ab5654cc83e77f8'}
]
for (const room of chapters) room.url = new URL(room.ref, root).href
const resources = ['manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png']
  .map(name => new URL(name, root).href)
const chapterPaths = new Set(chapters.map(room => new URL(room.url).pathname))
function chapterURL(url) {
  return url.origin === root.origin && chapterPaths.has(url.pathname) && /^\?chapter=[a-f0-9]{12}$/.test(url.search)
}

// A previous host may still need either of its original rooms, even with no
// iframe open. Only prune when the sole remaining page confirms our build.
// A legacy tab never sends that confirmation. Keep one rollback per file.
async function prune(cache, owner) {
  const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true})
  if (clients.some(c => c.url.startsWith(root.href) && c.id !== owner)) return
  const keep = new Set([...chapters.map(room => room.url), ...resources.map(url => url + iconQuery)])
  const prior = new Map()
  for (const request of await cache.keys()) {
    const url = new URL(request.url)
    if (keep.has(url.href)) continue
    const asset = resources.includes(url.origin + url.pathname) && /^\?i=[a-f0-9]{10}$/.test(url.search)
    if (!asset && !chapterURL(url)) continue
    if (prior.has(url.pathname)) await cache.delete(prior.get(url.pathname))
    prior.set(url.pathname,request)
  }
}
self.addEventListener('message', event => {
  if (event.data?.type !== 'hre:ready' || event.data.build !== build || !event.source?.url.startsWith(root.href)) return
  event.waitUntil(caches.open(storage).then(cache => prune(cache,event.source.id)).catch(()=>{}))
})

async function documentHash(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')
}
// Verify each document independently. An aborted deployment or a server's
// HTML error page must never displace a playable chapter.
async function verified(url, room) {
  const response = await fetch(url,{cache:'no-store'})
  if (!response.ok || response.redirected) throw Error('Chapter unavailable')
  const bytes = await response.arrayBuffer()
  if (room && bytes.byteLength !== room.bytes) throw Error('Chapter truncated')
  const sha = await documentHash(bytes)
  if (room ? sha !== room.sha : sha.slice(0,12) !== new URL(url).searchParams.get('chapter')) {
    throw Error('Wrong chapter')
  }
  return new Response(bytes,{headers:{'Content-Type':'text/html; charset=utf-8'}})
}
async function chapterResponse(cache, url, installing=false) {
  const saved = await cache?.match(url).catch(()=>null)
  if (saved) return saved
  const room = chapters.find(room => room.url === url)
  // The host can come from an older tab or a newer release. Do not serve
  // the currently deployed bytes under another build's URL.
  if (!room||!cache) return verified(url,room)
  if (!room.download) {
    room.download = verified(url,room).then(async response => {
      // CacheStorage can reject an otherwise valid document on a nearly full
      // phone. Keep a verified network body for each concurrent navigation.
      try { await cache.put(url,response.clone()); return null }
      catch { return response }
    })
      .finally(() => {room.download = null})
  }
  const fallback = await room.download
  if(fallback){
    if(installing)throw Error('Chapter storage unavailable')
    return fallback.clone()
  }
  const result=await cache.match(url)
  if(result)return result
  if(installing)throw Error('Chapter evicted')
  return verified(url,room)
}

// Search only the small ASCII markers. Decoding the entire embedded game as
// UTF-16 while its body is still needed for CacheStorage wastes tens of MB.
function includesMarker(bytes, text) {
  const first = text.charCodeAt(0)
  let start = bytes.indexOf(first)
  while (start >= 0) {
    let i = 1
    while (i < text.length && bytes[start+i] === text.charCodeAt(i)) i++
    if (i === text.length) return true
    start = bytes.indexOf(first,start+1)
  }
  return false
}
async function checkGame(response, version) {
  const bytes = new Uint8Array(await response.clone().arrayBuffer())
  if (version === build) {
    if (bytes.length !== shell.bytes) throw Error('Game truncated')
    if (await documentHash(bytes) !== shell.sha) throw Error('Wrong game')
    if (chapters.some(room => !includesMarker(bytes,room.ref))) throw Error('Room references do not match')
  }
  if (!includesMarker(bytes,'<meta name="game-build" content="' + version + '">') ||
      !includesMarker(bytes,'</body></html>')) throw Error('Incomplete build')
}
async function getGame(cache, version, installing=false) {
  const url = new URL(root)
  url.searchParams.set('v', version)
  const response = await fetch(url, {cache:'no-store'})
  if (!response.ok || response.redirected) throw Error('Game unavailable')
  await checkGame(response, version)
  // An older worker can display a newer shell online. Only the matching
  // worker commits the shell, after the room documents and icons are present.
  if (version === build) {
    // Keep the original URL (including ?v=) and response headers. During
    // installation there is no immediate navigation that needs a second body.
    await cache.put(root.href, installing ? response : response.clone())
  }
  return response
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(storage)
    // Serial downloads avoid simultaneously holding both decoded bundles on iOS.
    for (const room of chapters) await chapterResponse(cache,room.url,true)
    await cache.addAll(resources.map(url => new Request(url + iconQuery,{cache:'reload'})))
    await getGame(cache, build, true)
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

async function openGame(request) {
  const cache = await caches.open(storage)
  const saved = await cache.match(root.href)
  try {
    let version = new URL(request.url).searchParams.get('v')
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
  if (chapterURL(url)) {
    event.respondWith(caches.open(storage).catch(()=>null).then(cache => chapterResponse(cache,url.href))
      .catch(() => new Response('Глава недоступна',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})))
  } else if (request.mode === 'navigate' &&
      (url.pathname === root.pathname || url.pathname === root.pathname + 'index.html')) {
    event.respondWith(openGame(request).catch(()=>fetch(request)))
  } else if (resources.includes(url.origin + url.pathname) &&
             (!url.search || /^\?i=[a-f0-9]{10}$/.test(url.search))) {
    // Pre-03 versions cached the icons without their query string.
    const path = url.origin + url.pathname
    event.respondWith(caches.open(storage).then(async cache =>
      await cache.match(path + (url.search || iconQuery)) || await cache.match(path) || fetch(request)))
  }
})
