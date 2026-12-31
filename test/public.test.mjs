import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createHistoryReader} from '../lib/public-history.js'
import {decodeHistory} from '../lib/public-schema.js'

const site='https://nikoapi.xyz'
function fixture(at) {
  const common={schemaVersion:1,site,generatedAt:at}
  const files={
    'groups.json':{...common,groups:[{id:'g',ratio:1,models:['a']}]},
    'prices-30d.json':{...common,series:[{group:'g',model:'a',field:'input',unit:'CNY',points:[{at:at-1,base:null,ratio:null},{at,base:3,ratio:1}]}]},
    'changes-30d.json':{...common,changes:[{kind:'ratioDown',at,group:'g',before:1.5,after:1}]}
  }
  files['metadata.json']={...common,files:Object.fromEntries(Object.entries(files).map(([name,data])=>[name,createHash('sha256').update(JSON.stringify(data)).digest('hex')]))}
  return files
}
test('fixed anonymous paths, schema mismatch, bad digest and offline relaunch preserve the last good revision',async t=>{
  const root=await mkdtemp(join(tmpdir(),'niko-public-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  let docs=fixture(1234)
  const config={root,site,fetchImpl:async(url,options)=>{
    assert.equal(options.headers.authorization,undefined)
    assert.equal(options.redirect,'manual')
    assert.match(String(url),/^https:\/\/raw\.githubusercontent\.com\/SnowNight777\/dsh-nikoapi\/price-data\//)
    if(!docs)throw Error('offline')
    return Response.json(docs[new URL(url).pathname.split('/').pop()])
  }}
  const read=createHistoryReader(config)
  const initial=await read()
  assert.equal(initial.events[0].after,1)
  docs=fixture(1235); docs['groups.json'].groups[0].ratio=2
  assert.equal((await read({refresh:true})).at,1234)
  docs=fixture(1236);docs['metadata.json'].schemaVersion=2
  assert.equal((await read({refresh:true})).at,1234)
  docs=null
  const cached=await createHistoryReader(config)()
  assert.equal(cached.at,1234)
  assert.match(cached.error,/缓存/)
  const broken=structuredClone(cached.data)
  broken.prices.series[0].points[0].ratio=-1
  assert.throws(()=>decodeHistory(broken,site))
  assert.throws(()=>decodeHistory(cached.data,'https://other.example'))
})


test('manual retry via isolated transport, trusted primary, cache-only startup and stale protection',async t=>{
  const root=await mkdtemp(join(tmpdir(),'niko-failover-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  let hits=0, ts=1234, fail=true, code=0
  const ok=async u=>Response.json(fixture(ts)[new URL(u).pathname.split('/').pop()])
  const proxyFetch=async u=>{hits++;assert.equal(new URL(u).hostname,'raw.githubusercontent.com');return ok(u)}
  const fetchImpl=async u=>{if(code)return new Response('gone',{status:code});if(fail)throw Object.assign(Error(),{name:'AbortError'});return ok(u)}
  const reader=createHistoryReader({root,site,fetchImpl,proxyFetch})
  assert.equal((await reader({cacheOnly:true})).data,null)
  const [first,other]=await Promise.all([reader(),reader()]);assert.equal(first.at,1234);assert.equal(other.at,1234);assert.equal(hits,5)
  assert.match(first.source,/代理/)
  const cached=await createHistoryReader({root,site,fetchImpl})({cacheOnly:true});assert.equal(cached.lastSuccessAt,first.lastSuccessAt)
  code=404;const missing=await reader({refresh:true});assert.match(missing.error,/404/);assert.equal(missing.at,1234);assert.equal(hits,5)
  code=0;fail=false;ts=1100;const old=await reader({refresh:true});assert.match(old.error,/早于/);assert.equal(old.lastSuccessAt,first.lastSuccessAt)
  const urls=[];ts=1555
  const priority=createHistoryReader({root,site,primaryOrigin:'https://192.0.2.1',fetchImpl:async u=>{urls.push(String(u));return ok(u)}})
  assert.equal((await priority()).source,'服务器');assert.ok(urls.every(u=>u.startsWith('https://192.0.2.1/nikoapi/')))
  const fallback=createHistoryReader({root,site,primaryOrigin:'https://192.0.2.1',fetchImpl:async u=>{if(new URL(u).hostname==='192.0.2.1')throw Error('offline');return ok(u)}})
  const restored=await fallback();assert.equal(restored.source,'GitHub');assert.equal(restored.at,1555)
})
