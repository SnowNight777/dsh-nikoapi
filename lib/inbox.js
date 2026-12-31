import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { addEvents, comparePersonal, digest, preferences, privateSnapshot, visibleAlerts } from './price-alerts.js'

export async function writeCache(file, data) {
  await mkdir(dirname(file),{recursive:true})
  const tmp = file+'.tmp'
  await writeFile(tmp,JSON.stringify(data),{mode:0o600})
  await rename(tmp,file)
}
export async function readCache(file) {
  try { return JSON.parse(await readFile(file,'utf8')) }
  catch (error) { if (error.code==='ENOENT') return null; throw error }
}

// Mutations are serialized by the host operation queue, including between browser windows.
export function createInbox({root,site,privatePrices,siteStatus,identity,selection,history,clock=Date.now}) {
  const file = join(root,'notifications-v1.json')
  let store
  async function load() {
    if (!store) {
      const cache=await readCache(file)
      if (cache && (cache.version!==1 || !cache.accounts || !cache.mapping)) throw Error('unsupported notification cache')
      store=cache || {version:1, accounts:{},mapping:{},prefs:preferences()}
    }
    return store
  }
  const save=()=>writeCache(file,store)
  async function current() {
    await load()
    const local=await identity().catch(()=>null)
    const auth=digest([site,local])
    const id=store.mapping[auth] || auth
    return {auth,id,local,account:store.accounts[id]??={items:[]}}
  }
  function status(account) {
    const {keys,confirmed}=selection()
    const prefs=preferences(store.prefs)
    const alerts=visibleAlerts(account.items,prefs,keys,confirmed)
    const unread=alerts.filter(e=>!e.read)
    return {prefs, unread:prefs.badge?unread.length:0, alerts:unread, changes:account.items.slice(0,500), publicChanges:store.publicChanges||[],
      checkedAt:account.checkedAt||null,personalError:account.personalError||null,historyError:store.historyError||null}
  }
  async function check({startup=false}={}) {
    let {auth,account,local}=await current()
    if (startup && !store.prefs.startup) return status(account)
    const now=clock(), items=[]
    const [pub,personal]=await Promise.allSettled([history(),local ? privatePrices({etag:account.snapshot?.etag}) : null])
    let error=null
    if (personal.status==='rejected') error='暂时无法验证个人价格，保留上次基准。'
    else if (personal.value && !personal.value.notModified) {
      const statusData=await siteStatus().catch(()=>null)
      const next=statusData && privateSnapshot(personal.value,statusData)
      if (!next) error='个人价格数据不完整，本次未更新。'
      else {
        const id=digest([site,next.account])
        store.mapping[auth]=id
        account=store.accounts[id]??={items:[]}
        items.push(...comparePersonal(account.snapshot,next,now))
        account.snapshot=next
      }
    }
    account.personalError=error
    store.historyError=pub.status==='rejected'?'公开历史暂不可用':pub.value?.error||null
    if (pub.status==='fulfilled' && pub.value?.data) {
      const {events,at}=pub.value
      store.publicChanges=[...events].sort((a,b)=>b.at-a.at).slice(0,3)
      if (account.since==null) account.since=at
      items.push(...events.filter(e=>e.at>account.since))
      account.since=Math.max(at,account.since)
    }
    account.items=addEvents(account.items,items,now)
    account.checkedAt=now
    await save()
    return status(account)
  }
  async function notificationStatus() {
    const {account}=await current()
    const {unread,prefs,checkedAt,personalError,historyError}=status(account)
    return {unread,prefs,checkedAt,personalError,historyError}
  }
  async function notifications({claim=false}={}) {
    const {account,id}=await current()
    const result=status(account)
    const pending=claim && result.prefs.popup?result.alerts.filter(e=>!e.shown):[]
    const popup=result.prefs.merge?pending:pending.slice(0,1)
    if (popup.length) {
      for(const item of popup) item.shown=true
      await save()
    }
    return {...result,popup,scopeId:id}
  }
  async function markRead({ids,scopeId}) {
    const {account,id}=await current()
    if (scopeId!==id || !Array.isArray(ids)) throw Object.assign(Error('账号已变化，请刷新'),{code:'bad_input'})
    const read=new Set(ids)
    for(const item of account.items) if(read.has(item.id)) item.read=true
    await save()
    return notifications()
  }
  async function savePreferences(input) {
    await load(); store.prefs=preferences(input); await save()
    return notifications()
  }
  return {notificationStatus,notifications,markRead,savePreferences,check}
}
