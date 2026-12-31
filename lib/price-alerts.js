import { createHash } from 'node:crypto'

export const categories = ['ratioUp','ratioDown','groupAdded','groupRemoved','description','modelAdded','modelRemoved','personal','rule','base']
const defaults = new Set(['ratioUp','ratioDown','groupRemoved','modelRemoved','personal','rule'])
export function preferences(input = {}) {
  return {
    popup:input.popup!==false, badge:input.badge!==false, merge:input.merge!==false, startup:input.startup!==false,
    scope:input.scope==='all'?'all':'connected',
    kinds:Object.fromEntries(categories.map(k=>[k,typeof input.kinds?.[k]==='boolean'?input.kinds[k]:defaults.has(k)]))
  }
}
export const digest = obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex')
const number = n=>Number.isFinite(n) && n>=0 && n<=1e12
const comparable = v=>number(v)?Number(v.toPrecision(12)):undefined

// Do not use local cost-meter overrides or a guessed exchange rate for account prices.
export function privateSnapshot(data, status) {
  if (!data?.verified || !data.accountKey || !Array.isArray(data.rows) || !data.rows.length || !data.groupRatio) return null
  const prices = new Map()
  const currency = status.displayCurrency
  const exchange = currency==='USD'?1:status.usdExchangeRate
  if (!currency || !(exchange>0) || !Number.isFinite(exchange)) return null
  for (const row of data.rows) {
    if (!row.model || !Array.isArray(row.groups)) return null
    for (const group of row.groups.includes('all')?Object.keys(data.groupRatio):row.groups) {
      const ratio=data.groupRatio[group]
      if (!number(ratio)) return null
      const values=Object.create(null)
      const rule=digest([row.billingMode,row.quotaType,row.expressionRule??row.billingExpr,row.imagePriceExpr,row.variantFingerprint??row.variants??row.billingPluginVariants])
      if (row.expressionRates && row.expressionRule) {
        for (const [field,rate] of Object.entries(row.expressionRates)) {
          if (number(rate)) values[field]=comparable(rate*ratio*exchange)
        }
      } else if (!row.billingExpr && !row.imagePriceExpr && !row.variants?.length && !row.billingPluginVariants?.length) {
        if (row.quotaType===1 && number(row.modelPrice) && row.modelPrice>0) values['次']=comparable(row.modelPrice*ratio*exchange)
        if (row.quotaType===0 && number(row.modelRatio) && row.modelRatio>0) {
          const base=row.modelRatio*ratio*2*exchange
          const audioOut=number(row.audioRatio)&&number(row.audioCompletionRatio)?row.audioRatio*row.audioCompletionRatio:null
          for (const [field,multiplier] of Object.entries({'输入':1,'输出':row.completionRatio,'缓存读取':row.cacheRatio??1,'缓存写入':row.createCacheRatio,'图片':row.imageRatio,'音频输入':row.audioRatio,'音频输出':audioOut})) {
            if (number(multiplier)) values[field+' / 1M Token']=comparable(base*multiplier)
          }
        }
      }
      const id=JSON.stringify([group,row.model])
      if (prices.has(id)) return null
      prices.set(id,{group,model:row.model,currency,rule,values,ratio})
    }
  }
  return prices.size ? {account:data.accountKey,etag:data.etag,prices:Object.fromEntries(prices)} : null
}

export function comparePersonal(previous, current, at) {
  if (!previous || !current || previous.account!==current.account) return []
  const changes=[], seenGroups=new Set()
  for (const [id,row] of Object.entries(current.prices)) {
    const old=previous.prices[id]
    if (!old) continue
    const change = {at,group:row.group,model:row.model,name:row.model,source:'personal'}
    if (old.ratio!==row.ratio) {
      if(!seenGroups.has(row.group)) changes.push({at,group:row.group,name:row.group,source:'personal',kind:'rule',before:old.ratio,after:row.ratio,unit:'×',detail:'账号适用倍率变化'})
      seenGroups.add(row.group)
      continue
    }
    if (old.rule!==row.rule || old.currency!==row.currency || Object.keys(old.values).join('|')!==Object.keys(row.values).join('|')) {
      changes.push({...change,kind:'rule',detail:'计费规则或单位变化'})
      continue
    }
    for (const [field,after] of Object.entries(row.values)) {
      const before=old.values[field]
      if (field==='缓存读取 / 1M Token' && before===old.values['输入 / 1M Token'] && after===row.values['输入 / 1M Token']) continue
      if (!number(before)||!number(after)||before===after) continue
      changes.push({...change,kind:'personal',field,unit:row.currency,before,after})
    }
  }
  return changes
}

export function visibleAlerts(events,prefs,keys,confirmed) {
  const groups = new Set(keys.flatMap(k=>[k.group,...(k.autoGroups||[])]).filter(Boolean))
  const ids = new Set(confirmed.map(row=>row.modelId))
  return events.filter(event=>prefs.kinds[event.kind] && (prefs.scope==='all' || groups.has(event.group) ||
    ((!event.group || groups.has('auto') || keys.some(k=>!k.group)) && ids.has(event.model))))
}

export function addEvents(stored, items, now) {
  const cutoff=now-30*86400_000
  const entries=new Map(stored.filter(e=>e.at>=cutoff).map(e=>[e.id,e]))
  for (const item of items) {
    if (!Number.isFinite(item.at) || item.at<cutoff || item.at>now+300_000) continue
    const id=digest([item.source,item.kind,item.at,item.group,item.model,item.field,item.before,item.after,item.detail])
    if (!entries.has(id)) entries.set(id,{...item,id,read:false,shown:false})
  }
  return [...entries.values()].sort((a,b)=>b.at-a.at).slice(0,5000)
}
