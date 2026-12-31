import { createHash } from 'node:crypto'

const names={groups:'groups.json',changes:'changes-30d.json',prices:'prices-30d.json'}
const kinds=new Set(['ratioUp','ratioDown','groupAdded','groupRemoved','description','modelAdded','modelRemoved','base'])
const value=n=>Number.isFinite(n)&&n>=0&&n<=1e12
const time=n=>Number.isSafeInteger(n)&&n>0
const text=s=>typeof s==='string'&&s.length<=1024
function requireValid(condition) {
  if (!condition) throw Error('invalid price-data document')
}

export function decodeHistory(data,site,raw) {
  const {metadata,prices,changes,groups}=data
  const at=metadata?.generatedAt
  requireValid(metadata?.schemaVersion===1 && metadata.site===site && time(at))
  for (const [key,file] of Object.entries(names)) {
    const doc=data[key]
    requireValid(doc?.schemaVersion===1 && doc.site===site && doc.generatedAt===at)
    const hash=metadata.files?.[file]
    requireValid(typeof hash==='string' && /^[0-9a-f]{64}$/.test(hash))
    if(raw) requireValid(createHash('sha256').update(raw[key]).digest('hex')===hash)
  }
  requireValid(Array.isArray(groups.groups)&&groups.groups.length && Array.isArray(prices.series) && Array.isArray(changes.changes))
  for(const row of groups.groups) {
    requireValid(text(row.id)&&row.id && value(row.ratio)&&row.ratio>0 && Array.isArray(row.models)&&row.models.every(text))
  }
  for(const series of prices.series) {
    requireValid(text(series.group)&&text(series.model)&&text(series.unit)&&text(series.field)&&Array.isArray(series.points))
    let prior=0
    for (const point of series.points) {
      requireValid(time(point.at)&&point.at<=at&&point.at>prior)
      requireValid((point.base===null||value(point.base))&&(point.ratio===null||value(point.ratio)&&point.ratio>0))
      if (point.reason==='schedule'||['timeFactor','rawBase','finalPrice','schedule'].some(k=>k in point)) {
        requireValid(!!series.model && value(point.base)&&value(point.ratio)&&point.ratio>0 && value(point.rawBase)&&value(point.timeFactor)&&point.timeFactor>0&&value(point.finalPrice))
        requireValid(Array.isArray(point.schedule)&&point.schedule.length>0&&point.schedule.length<=12)
        const date=new Date(point.at+28800000),hour=date.getUTCHours(),day=date.getUTCDay()
        let expected=1
        for(const r of point.schedule){
          requireValid(Array.isArray(r)&&r.length===6&&r.slice(0,4).every(Number.isInteger))
          const [a,b,l,u,x,y]=r
          requireValid(a>=0&&a<b&&b<=24&&l>=0&&l<=u&&u<=6&&[x,y].every(n=>value(n)&&n>0&&n<=1000))
          expected=Number((expected*(hour>=a&&hour<b&&day>=l&&day<=u?x:y)).toPrecision(14))
        }
        requireValid(expected===point.timeFactor && point.base===Number((point.rawBase*expected).toPrecision(14)) && point.finalPrice===Number((point.base*point.ratio).toPrecision(14)))
      }
      prior=point.at
    }
  }
  const events=changes.changes.map(e=>{
    requireValid(time(e.at)&&e.at<=at&&kinds.has(e.kind)&&text(e.group))
    requireValid([e.before,e.after].every(n=>n==null||value(n)))
    requireValid([e.model,e.field,e.unit].every(v=>v==null||text(v)))
    return {at:e.at,kind:e.kind,name:e.model||e.group,source:'public',model:e.model,field:e.field,group:e.group,
      before:e.before,after:e.after,unit:e.unit,detail:typeof e.detail==='string'?e.detail.slice(0,2048):''}
  })
  return {data,at,events}
}
