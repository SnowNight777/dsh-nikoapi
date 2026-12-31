import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createInbox} from '../lib/inbox.js'
import {privateSnapshot,comparePersonal} from '../lib/price-alerts.js'

const facts={displayCurrency:'CNY',quotaPerUnit:500_000,usdExchangeRate:1}
test('same tier compares exact prices once, different tier only reports rule change',()=>{
  const price=(rate,condition)=>privateSnapshot({verified:true,accountKey:'one',groupRatio:{vip:0.75},rows:[{
    model:'tier',groups:['vip'],billingExpr:`p * ${rate}`,expressionRates:{'低档 · 输入 / 1M Token':rate},expressionRule:condition
  }]},facts)
  const [first]=comparePersonal(price(12,'original'),price(8,'original'),100)
  assert.deepEqual([first.before,first.after,first.kind],[9,6,'personal'])
  assert.deepEqual(comparePersonal(price(12,'original'),price(8,'changed'),100).map(e=>e.kind),['rule'])
})
const raw=(accountKey='a',ratio=1,value=2)=>({verified:true,accountKey,groupRatio:{pro:ratio},rows:[{model:'m',groups:['pro'],quotaType:0,modelRatio:value,completionRatio:3}]})
test('bad ratios and missing prices never produce a free or comparable quote',()=>{
  for(const r of [-1,NaN,Infinity,null]) assert.equal(privateSnapshot(raw('a',r),facts),null)
  assert.equal(Object.values(privateSnapshot(raw('a',0),facts).prices)[0].ratio,0)
  const a=privateSnapshot(raw(),facts)
  assert.equal(comparePersonal(a,privateSnapshot(raw('b',1,9),facts),1).length,0)
  const changes=comparePersonal(a,privateSnapshot(raw('a',1,6),facts),1)
  assert.equal(changes.find(e=>e.field?.startsWith('输入')).before,4)
  assert.equal(changes.find(e=>e.field?.startsWith('输入')).after,12)
  const ratioOnly=comparePersonal(a,privateSnapshot(raw('a',2,3),facts),1)
  assert.equal(ratioOnly.length,1)
  assert.equal(ratioOnly[0].unit,'×')
  const missing=raw('a',1,null)
  assert.deepEqual(comparePersonal(a,privateSnapshot(missing,facts),1).map(e=>e.kind),['rule'])
})
test('first baseline, claim once, persisted read state, offline retention and account isolation',async t=>{
  const root=await mkdtemp(join(tmpdir(),'niko-alerts-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  let time=10000,who='a',amount=1,down=false
  const options={root,site:'https://nikoapi.xyz',clock:()=>time,identity:async()=>who,selection:()=>({keys:[{group:'pro'}],confirmed:[]}),
    siteStatus:async()=>facts,privatePrices:async()=>{if(down)throw Error('offline');return raw(who,1,amount)},
    history:async()=>({data:{},events:[{at:time-1,group:'pro',source:'public',kind:'ratioUp',before:1,after:2}],at:time})}
  const inbox=createInbox(options)
  assert.equal((await inbox.check()).unread,0)
  time+=10;amount=2
  assert.equal((await inbox.check()).unread,3)
  const first=await inbox.notifications({claim:true})
  assert.equal(first.popup.length,3)
  assert.equal((await inbox.notifications({claim:true})).popup.length,0)
  down=true
  assert.equal((await inbox.check()).unread,3)
  who='b';down=false
  assert.equal((await inbox.check()).unread,0)
  await assert.rejects(inbox.markRead({scopeId:first.scopeId,ids:[]}))
  who='a'
  await inbox.markRead({scopeId:first.scopeId,ids:first.alerts.map(e=>e.id)})
  assert.equal((await createInbox(options).check()).unread,0)
  assert.equal((await createInbox({...options,site:'https://different.example'}).notificationStatus()).unread,0)
})
