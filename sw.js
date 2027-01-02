'use strict'
// Current engine shell + per-room cache. Keep the prior edition's cache
// independent so an open session on the old home screen can finish.
const root=new URL('./',self.registration.scope), build='3e01a21d', assets={"alley/index.html":{"size":27135421,"hash":"3e90891101c75704b38bf867d5550fe56dc5e61141dfe9099d67dcb38ad255da"},"apple-touch-icon.png":{"size":24264,"hash":"0445102799891c42558189afd54229f2892156094d37b9dab9aef6a02f659ca8"},"bindery/index.html":{"size":50729821,"hash":"a2d13fa480b627bc5045303bc91d53e61dbd30bf7114edbdd93934cb05721497"},"engine/alley.pck":{"size":28690808,"hash":"955e5f3bae997cb604bba12e3b5479533134e68283ee767f2106c9f6650a3a21"},"engine/cinema.pck":{"size":10005976,"hash":"39df76d15be9f48d7a3a1d9d27e2060585e00e1756aa6902ec6a4545a52887a2"},"engine/classic.pck":{"size":38523824,"hash":"c44736394abebbd65d2a9d7b1a639628784bd3f3a3968074f83c9c35e4889af8"},"engine/g48.audio.position.worklet.js":{"size":2968,"hash":"9563a71ccf01e408b2ca37f5a0c9945a49f03c24971c3c7b88bc0c8f047a74a9"},"engine/g48.audio.worklet.js":{"size":7298,"hash":"5b476a9c9ce642c0ee4256436d1bc31d9c38f868aca0f9a8e2a57c18d2dec2a3"},"engine/g48.js":{"size":282807,"hash":"c430d0e8fbfdbb756b1809ef7b5bb5a3131325ed100bd23c8ff9f353129bbd16"},"engine/g48.wasm":{"size":32012415,"hash":"ff9a6dd128625680e56144c68144397c3ae8118f7b4af23ade85e5adee4446e0"},"engine/garden.pck":{"size":13332264,"hash":"6ed0fad137568085d03569083d99df2e1d56b86fe40f1d3509bfe308fe4d4698"},"engine/lake.pck":{"size":36409076,"hash":"094f9f62d1e6eaeebf033790376a0aea79f5df47ec78f4fe6db109ace66ade2b"},"engine/main.pck":{"size":9423088,"hash":"2c47be639032e6609975c81f5ac12437c7e1bb743dc4f68003d568d8df3bdd17"},"engine/street.webp":{"size":480736,"hash":"124004a4821e9c742c00fc488dd81588192b4675fc84122fc2f327d7d214fabd"},"engine/tower.pck":{"size":11345228,"hash":"9d14f13b1d14551c596700d4ebc695bdda33bcec498b88653dca27d96156affb"},"icon-192.png":{"size":27451,"hash":"c0f5312d322c54c52c1019fd64c29a7e66c5cd8c1ae5c30d874a793f417ee8a2"},"icon-512.png":{"size":200849,"hash":"8aa4b1c72fda32c9f7d0fbcdbef0928c194b71bd9f0bc3050353aa535fc5f47d"},"manifest.webmanifest":{"size":415,"hash":"21a1df2f1ca0fb0a4a278d05cb8188f8b9de463f829be37e912781cf2d321225"},"previous.html":{"size":23593492,"hash":"9542f41e10f400eaf1d5ced70d06ef3d633355ea7316cd1d163be06966a507b4"},"index.html":{"size":20049,"hash":"06b3ad3bea00f9c2f2a2c6e018abcc216175e69c047bb33d126142ab5c897d3b"}}
const storage='hidden-rooms-godot:'+root.pathname, oldStorage='hidden-rooms-escape:'+root.pathname
const core=['engine/g48.js','engine/g48.wasm','engine/g48.audio.worklet.js','engine/g48.audio.position.worklet.js','engine/street.webp','engine/main.pck','manifest.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png']
const find=n=>assets[n]?.hash.slice(0,12)
const key=n=>new URL(n+(n==='index.html'?'?v='+build:n==='manifest.webmanifest'||n.endsWith('.png')?'?i=fba9249f6b':'?g='+find(n)),root).href
const digest=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('')
async function payload(name,response) {
  if(!['engine/g48.wasm','engine/main.pck'].includes(name)||!response.body?.getReader)return response.arrayBuffer()
  const data=new Uint8Array(assets[name].size)
  const reader=response.body.getReader()
  let offset=0,stamp=0,tabs=null
  while(true){
    const piece=await reader.read()
    if(piece.done)break
    if(offset+piece.value.length>data.length){await reader.cancel();throw Error('Large response')}
    data.set(piece.value,offset)
    offset+=piece.value.length
    if(Date.now()-stamp>270||offset===data.length){
      stamp=Date.now()
      try{
        tabs=tabs||await self.clients.matchAll({type:'window',includeUncontrolled:true})
        for(const target of tabs)if(target.url.startsWith(root.href))target.postMessage({type:'hre:bytes',build,name,size:offset})
      }catch{}
    }
  }
  if(offset!==data.length)throw Error('Partial response')
  return data.buffer
}
async function checked(name,source,mode='no-store'){
  const r=await fetch(source,{cache:mode,redirect:'error'})
  if(!r.ok||r.redirected)throw Error('Unavailable')
  const b=await payload(name,r)
  if(b.byteLength!==assets[name].size||await digest(b)!==assets[name].hash)throw Error('Version mismatch')
  const type=name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'application/javascript':name.endsWith('.html')?'text/html; charset=utf-8':r.headers.get('Content-Type')||'application/octet-stream'
  return new Response(b,{status:200,headers:{'Content-Type':type,'Content-Length':String(b.byteLength)}})
}
async function fromCache(name,demand=false){
  const k=key(name)
  const cache=await caches.open(storage).catch(()=>null)
  const found=await cache?.match(k).catch(()=>null)
  if(found)return found
  const runtime=name.startsWith('engine/g48.')
  const url=runtime?new URL(name,root).href:name==='previous.html'?new URL(name+'?g='+find(name),root).href:k
  const result=await checked(name,url,runtime?'force-cache':'no-store')
  if(cache){
    try{await cache.put(k,result.clone())}
    catch(e){if(demand)throw e}
  }else if(demand)throw Error('Cache unavailable')
  return result
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  for(const name of core)await fromCache(name,true)
  await fromCache('index.html',true)
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('message',event=>{
  if(event.data?.type!=='hre:ready'||event.data.build!==build||!event.source?.url.startsWith(root.href))return
  event.waitUntil((async()=>{
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    if(tabs.some(c=>c.id!==event.source.id&&c.url.startsWith(root.href)))return
    const cache=await caches.open(storage)
    const keep=new Set(Object.keys(assets).map(key))
    const last=new Map()
    for(const item of await cache.keys()){
      if(keep.has(item.url)||!item.url.startsWith(root.href))continue
      const u=new URL(item.url)
      if(!assets[u.pathname.slice(root.pathname.length)])continue
      if(last.has(u.pathname))await cache.delete(last.get(u.pathname))
      last.set(u.pathname,item)
    }
  })().catch(()=>{}))
})
async function home(request,url){
  const v=url.searchParams.get('v')
  if(v&&v!==build&&/^[a-f0-9]{8}$/.test(v)){
    try{
      const net=await fetch(request,{cache:'no-store',redirect:'error'})
      if(net.ok){
        const doc=await net.clone().text()
        if(doc.includes('<meta name="game-build" content="'+v+'">')&&doc.includes('</body></html>'))return net
      }
    }catch{}
  }
  return fromCache('index.html')
}
async function legacy(name,url){
  let fallback
  if(name==='previous.html')return fromCache(name)
  try{
    const cache=await caches.open(oldStorage)
    fallback=await cache.match(url.href)
    if(fallback)return fallback
  }catch{}
  if(url.searchParams.get('chapter')!==find(name))return fetch(url)
  return fromCache(name)
}
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||!request.url.startsWith(root.href))return
  const u=new URL(request.url),name=u.pathname.slice(root.pathname.length)
  if(request.mode==='navigate'&&(!name||name==='index.html')){
    event.respondWith(home(request,u).catch(()=>fetch(request)))
    return
  }
  if(!Object.prototype.hasOwnProperty.call(assets,name))return
  if(name==='previous.html'||name==='bindery/index.html'||name==='alley/index.html'){
    event.respondWith(legacy(name,u).catch(()=>new Response('Для первого запуска этой версии нужен интернет.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})))
    return
  }
  if(name==='index.html')return
  const g=u.searchParams.get('g')
  if(g&&g!==find(name)){
    event.respondWith(caches.open(storage).then(async c=>await c.match(request)||fetch(request)))
    return
  }
  event.respondWith(fromCache(name).catch(()=>fetch(request)))
})
