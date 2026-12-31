import { join } from 'node:path'
import { Agent, get } from 'node:https'
import { Readable } from 'node:stream'
import { requestJson } from './http.js'
import { readCache, writeCache } from './inbox.js'
import { decodeHistory } from './public-schema.js'

const github = 'https://raw.githubusercontent.com/SnowNight777/dsh-nikoapi/price-data/'
const paths = {metadata:'metadata.json',groups:'groups.json',changes:'changes-30d.json',prices:'prices-30d.json'}
const allowed = new Set(Object.values(paths).map(p=>github+p))
const messages = {timeout:'请求超时',network:'网络连接失败',missing:'文件未发布或路径不存在（404）',
  limited:'请求受限，请稍后再试',upstream:'数据服务暂不可用',invalid:'数据完整性校验失败',
  stale:'数据版本早于本地缓存',mixed:'数据正在更新，前后版本不一致',disk:'本地缓存写入失败'}
const failure = kind => Object.assign(new Error(kind),{kind})
function classify(e) {
  if (e?.kind) return e.kind
  if (e?.status===404) return 'missing'
  if (e?.status===429 || e?.status===403) return 'limited'
  if (e?.status>=500) return 'upstream'
  if (e?.code==='TIMEOUT') return 'timeout'
  if (e?.code==='NETWORK' || e?.code==='NO_FETCH') return 'network'
  return 'invalid'
}

// Local opt-in, never inherited by private APIs. Native agents support proxyEnv
// from Node 22.21 / 24.5. Do not change the process dispatcher or TLS policy.
export function publicProxyFetch(proxy) {
  const [major,minor]=process.versions.node.split('.').map(Number)
  if (!(major>24 || major===24&&minor>=5 || major===22&&minor>=21)) return null
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(proxy||'') || Number(proxy.split(':').pop())>65535) return null
  const agent=new Agent({proxyEnv:{HTTPS_PROXY:proxy},keepAlive:false})
  return (url,{signal})=>new Promise((resolve,reject)=>{
    if (!allowed.has(String(url))) return reject(failure('invalid'))
    const req=get(url,{agent,signal,headers:{Accept:'application/json','Accept-Encoding':'identity'},rejectUnauthorized:true},res=>{
      const status=res.statusCode
      if (status!==200) {res.destroy();reject(failure(status===404?'missing':status===429||status===403?'limited':'upstream'));return}
      resolve(new Response(Readable.toWeb(res),{status:200}))
    })
    req.on('error',reject)
  })
}

// Only a local operator may set this origin, never an RPC caller. No HTTP fallback.
function primaryPrefix(origin) {
  if (!origin) return null
  try {
    const url=new URL(origin)
    if (url.protocol==='https:' && url.origin===origin && !url.port) return origin+'/nikoapi/'
  } catch {}
  return null
}
export function createHistoryReader({root,site,fetchImpl,now=Date.now,primaryOrigin,proxyFetch}) {
  const file=join(root,'public-history-v1.json')
  const primary=primaryPrefix(primaryOrigin)
  let cached, inflight, checked=null, error=null, lastSuccessAt=null, source=null
  async function load() {
    if (cached!==undefined) return
    try {
      const raw=await readCache(file)
      if (raw) {
        const record=decodeHistory(raw,site)
        if (record.at<=now()+300000) {
          cached=record
          const sync=raw.localSync
          if (Number.isSafeInteger(sync?.at) && sync.at>0 && sync.at<=now()+300000) lastSuccessAt=sync.at
          source='本地缓存'
        }
      }
    } catch {}
    cached??=null
  }
  async function batch(prefix,transport) {
    const abort=new AbortController()
    const timer=setTimeout(()=>abort.abort(),14000)
    async function download(name) {
      const response=await requestJson({url:prefix+paths[name],origin:new URL(prefix).origin,fetch:transport,
        signal:abort.signal,timeoutMs:6500,maxBytes:name==='metadata'?65536:32*1024*1024})
      if (response.status!==200) throw Object.assign(failure(classify({status:response.status})),{status:response.status})
      if (!response.body) throw failure('invalid')
      return response
    }
    try {
      const meta=await download('metadata')
      if (cached && JSON.stringify(cached.data.metadata)===JSON.stringify(meta.body)) return cached
      if (meta.body.generatedAt<(cached?.at||0)) throw failure('stale')
      const [groups,changes,prices]=await Promise.all(['groups','changes','prices'].map(download))
      const final=await download('metadata')
      if (final.text!==meta.text) throw failure('mixed')
      const data={metadata:meta.body,groups:groups.body,changes:changes.body,prices:prices.body}
      const result=decodeHistory(data,site,{groups:groups.text,changes:changes.text,prices:prices.text})
      if (result.at>now()+300000 || !result.data.prices.series.length) throw failure('invalid')
      if (cached && result.at===cached.at) throw failure('mixed')
      return result
    } finally {clearTimeout(timer);abort.abort()}
  }
  async function refresh() {
    const routes=[]
    if (primary) routes.push(['服务器',primary,fetchImpl])
    routes.push(['GitHub',github,fetchImpl])
    const errors=[]
    for (const [label,prefix,transport] of routes) {
      try {
        const next=await batch(prefix,transport)
        const at=now()
        try { await writeCache(file,{metadata:next.data.metadata,groups:next.data.groups,changes:next.data.changes,prices:next.data.prices,localSync:{at}}) }
        catch {throw failure('disk')}
        cached=next; lastSuccessAt=at; source=label; checked=at
        error=errors.length && primary && prefix===github ? errors[0]+'，已改用 GitHub。' : null
        return
      } catch(e) {
        const kind=classify(e)
        errors.push(label+'：'+(messages[kind]||messages.invalid))
        if (kind==='disk') break
        if(label==='GitHub' && proxyFetch && ['timeout','network','upstream'].includes(kind)) routes.push(['GitHub（本机代理）',github,proxyFetch])
      }
    }
    checked=now();source=cached?'本地缓存':null
    error=errors.join('；')+(cached?'。显示上次通过校验的缓存。':'。')
  }
  return async function read({refresh:force=false,cacheOnly=false}={}) {
    if (site!=='https://nikoapi.xyz') return {data:null,error:'当前管理站点不使用 NikoAPI 公开历史。'}
    await load()
    if (!cacheOnly) {
      if (checked===null || force || now()-checked>=(error?60_000:5*60_000)) inflight??=refresh().finally(()=>{inflight=null})
      if (inflight) await inflight
    }
    return {data:null,events:[],...cached,error,source,lastSuccessAt}
  }
}
