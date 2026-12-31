import test from 'node:test'
import assert from 'node:assert/strict'
import {createKeyDrafts} from '../lib/key-drafts.js'

const edit={name:'A',group:'g',unlimitedQuota:true,remainQuota:0,expiresAt:-1}
const row={id:1,remove:false,active:true}
function setup() {
  const writes=[]
  const keys=[{id:1,...edit}]
  const api=createKeyDrafts({directory:async()=>({items:keys,complete:true}),account:async()=>1,selection:()=>'',autoGroups:async()=>({groups:[]}),pricing:async()=>null,
    portal:{editKey:async k=>writes.push(k),deleteKey:async k=>writes.push(k.id),createKey:async k=>{keys.unshift({id:9,...k});writes.push('create')}},
    invalidate(){},commit:async active=>writes.push(active)})
  return {api,writes,keys}
}
test('cancel and unconfirmed deletion cannot change the directory or selection',async()=>{
  const {api,writes}=setup()
  await api.keyDraft()
  assert.deepEqual(writes,[])
  const {revision}=await api.keyDraft()
  const rows=[{...row,active:false,remove:true}]
  await assert.rejects(api.applyKeys({revision,rows}),/逐项确认/)
  await assert.rejects(api.applyKeys({revision,rows,approved:[1]}),/失效/)
  assert.deepEqual(writes,[])
})
test('explicit delete only once; deselect alone never sends DELETE',async()=>{
  const {api,writes}=setup()
  await api.applyKeys({...await api.keyDraft(),rows:[{...row,active:false}]})
  assert.deepEqual(writes,[[]])
  const second={...await api.keyDraft(),rows:[{...row,active:false,remove:true}],approved:[1]}
  await api.applyKeys(second)
  await assert.rejects(api.applyKeys(second))
  assert.deepEqual(writes,[[],1,[]])
})
test('concurrent upstream changes invalidate the draft; POST reconciliation uses ids not names',async()=>{
  const {api,writes,keys}=setup()
  const initial=await api.keyDraft()
  keys[0].group='other'
  await assert.rejects(api.applyKeys({...initial,rows:[row]}),/已变化/)
  assert.deepEqual(writes,[])
  await api.applyKeys({...await api.keyDraft(),rows:[row,{...row,id:-1,edit}]})
  assert.deepEqual(writes,['create',[{id:1},{id:9}]])
})
