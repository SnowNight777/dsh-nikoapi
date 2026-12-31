import { randomUUID } from 'node:crypto'
import { normalizeGroups } from './groups.js'

const bad = message => Object.assign(new Error(message), {code:'bad_input'})
const fingerprint = rows => JSON.stringify(rows.map(k=>[k.id,k.name,k.group,k.autoGroups,k.crossGroupRetry,k.status,k.unlimitedQuota,k.expiresAt,k.remainQuota]).sort((a,b)=>a[0]-b[0]))
function validate(rows, before, approved) {
  if (!Array.isArray(rows) || !Array.isArray(approved) || rows.length>before.length+50) throw bad('无效的 Key 草稿')
  const ids = new Set(before.map(k=>k.id))
  const seen = new Set()
  for (const k of rows) {
    if (!Number.isSafeInteger(k?.id)||!k.id||seen.has(k.id)||typeof k.active!=='boolean'||typeof k.remove!=='boolean') throw bad('Key 草稿标识有误')
    if (k.id>0 && !ids.delete(k.id)) throw bad('目标 Key 不在原始目录中')
    if (k.remove && (k.active||k.edit||k.id<0||!approved.includes(k.id))) throw bad('永久删除必须逐项确认')
    if (k.id<0 && !k.edit) throw bad('新建 Key 缺少配置')
    if (k.edit) {
      const e=k.edit
      if (typeof e.name!=='string'||!e.name.trim()||Buffer.byteLength(e.name.trim())>50||/^(sk-|nap_)/i.test(e.name.trim())||typeof e.group!=='string'||
        typeof e.unlimitedQuota!=='boolean'||!Number.isSafeInteger(e.remainQuota)||e.remainQuota<0||
        !Number.isSafeInteger(e.expiresAt)||e.expiresAt< -1||e.autoGroups!=null&&(!Array.isArray(e.autoGroups)||e.autoGroups.some(g=>typeof g!=='string'))) throw bad('名称、分组、额度或期限无效')
    }
    seen.add(k.id)
  }
  if (ids.size || approved.length!==rows.filter(k=>k.remove).length) throw bad('请重新核对全部 Key')
}

// Opening the dialog may refresh a cache, never the saved selection or registered routes.
export function createKeyDrafts({directory, pricing, autoGroups, selection, account, portal, invalidate, commit}) {
  const drafts = new Map()
  async function current() {
    const dir = await directory()
    if (!dir.complete) throw bad('主站目录不完整，请刷新后再试')
    return dir.items
  }
  async function keyDraft() {
    const [keys,table,auto] = await Promise.all([current(), pricing().catch(()=>null),autoGroups()])
    const revision=randomUUID()
    while(drafts.size>=12) drafts.delete(drafts.keys().next().value)
    drafts.set(revision,{expires:Date.now()+15*60_000,account:await account(),list:fingerprint(keys),selection:selection()})
    return {revision,keys,autoGroups:auto.groups,autoGroupLimit:auto.maxCount,
      groups:normalizeGroups({usableGroup:table?.usableGroup,groupRatio:table?.groupRatio})}
  }
  async function applyKeys({revision,rows,approved=[]}) {
    const previous=drafts.get(revision)
    drafts.delete(revision)
    if (!previous || previous.expires<Date.now() || previous.account!==await account() || previous.selection!==selection()) throw bad('草稿已失效或本机选择已变更，请重新核对')
    let before=await current()
    if (previous.list!==fingerprint(before)) throw bad('主站 Key 已变化，请重新核对')
    validate(rows,before,approved)
    const active=rows.filter(k=>k.active&&k.id>0).map(k=>k.id)
    let attempted=false
    try {
      for (const row of rows.filter(k=>k.edit)) {
        const {name,group,autoGroups,crossGroupRetry,unlimitedQuota,remainQuota,expiresAt}=row.edit
        const payload={name:name.trim(),group,autoGroups:group==='auto'?autoGroups??[]:[],crossGroupRetry:group==='auto'&&crossGroupRetry===true,unlimitedQuota,remainQuota,expiresAt}
        for(const key of ['modelLimitsEnabled','modelLimits','allowIps','allowUserQuotaQuery']) {
          if (Object.hasOwn(row.edit,key)) payload[key]=row.edit[key]
        }
        attempted=true
        if (row.id>0) { await portal.editKey({...payload,id:row.id}); continue }
        // POST /token/ does not provide an id. Never guess the newest id or use a name alone.
        const ids=new Set(before.map(k=>k.id))
        await portal.createKey(payload)
        before=await current()
        const added=before.filter(k=>!ids.has(k.id)&&k.name===payload.name)
        if (added.length!==1) throw bad('无法唯一识别新建 Key')
        if (row.active) active.push(added[0].id)
      }
      for (const k of rows.filter(row=>row.remove)) {
        attempted=true
        await portal.deleteKey({id:k.id,confirmed:true})
      }
      if (attempted) invalidate()
      return await commit(active.map(id=>({id})),attempted)
    } catch (err) {
      if (!attempted) throw err
      invalidate()
      const scope = err?.scope || err?.code==='scope_missing' ? '请检查 api_key:write 权限。' : ''
      throw bad(`操作未全部完成。${scope}主站可能已写入部分变更，请重新读取后核对，勿重复提交。`)
    }
  }
  return {keyDraft,applyKeys}
}
