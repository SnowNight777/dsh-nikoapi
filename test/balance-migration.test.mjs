import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { balanceEntry, planBalanceBinding, BALANCE_VAR } from '../lib/costmeter.js'
import { emptyState } from '../lib/state.js'
import { startMockHost } from './mock-host.mjs'

const origin = 'https://main.example', alias = 'https://relay.example'
const main = balanceEntry({origin}), old = balanceEntry({origin:alias})
const own = row => ({url:row.request.url,credentialVar:BALANCE_VAR})
const opts = { origin, officialOrigins:[origin,alias], ownedBalance:own(main) }
const foreign = {label:'Other query', request:{url:'https://other.example/api/user/self'}}
const plan = (customBalances, args={}) => planBalanceBinding({customBalances}, {...opts,...args})

test('upgrade moves the owned query in place, including when all eight slots are occupied',()=>{
  const customized = {...old, refreshMinutes:31, display:'settings', enabled:false}
  const rows = [foreign,customized,...Array(6).fill(foreign)]
  const result = plan(rows,{ownedBalance:own(old),officialOrigins:[]})
  assert.equal(result.relocated,true)
  assert.equal(result.created,false)
  assert.deepEqual(result.balance,own(main))
  assert.deepEqual(result.patch,{customBalances:[foreign,{...main,refreshMinutes:31,display:'settings',enabled:false},...Array(6).fill(foreign)]})
  assert.equal(plan(result.patch.customBalances).changed,false)
  assert.equal(customized.request.url,old.request.url)
})

test('repair the precise v0.2.0 appended pair once; no change to unrelated positions or prices',()=>{
  const rows = [old,foreign,main]
  const result=plan(rows)
  assert.equal(result.deduplicated,true)
  assert.deepEqual(result.patch,{customBalances:[main,foreign]})
  assert.deepEqual(rows,[old,foreign,main])
  assert.equal(plan(result.patch.customBalances).changed,false)
})

test('never merge different credentials, edited queries, ambiguous origins or unowned rows',()=>{
  const modified = {...old, request:{...old.request,headers:{...old.request.headers,Accept:'application/json'}}}
  for(const rows of [[modified,main],[old,{...main,refreshMinutes:40}],[old,main,foreign],[main,main],
    [old,old,main],[{...old,enabled:false},main],[balanceEntry({origin:alias,credentialVar:'ANOTHER_ACCOUNT'}),main],
    [balanceEntry({origin:'https://unverified.example'}),main]]) assert.equal(plan(rows).changed,false)
  assert.equal(plan([old,main],{ownedBalance:null}).changed,false)
  assert.equal(plan([old,main],{officialOrigins:[]}).changed,false)
  assert.equal(plan([old],{ownedBalance:null}).changed,false)
  assert.equal(plan([modified],{ownedBalance:own(old)}).changed,false)
  assert.equal(plan([old,{...main,label:'My query'}],{ownedBalance:own(old)}).changed,false)
})

test('real host starts with a duplicate, writes one balance-only patch and never repeats it',async()=>{
  const initial = emptyState()
  initial.costBinding.balance = own(main)
  initial.lines.official = [{url:origin},{url:alias}]
  initial.selectedKeys = [{id:11,name:'sample',group:'default',status:'enabled'}]
  initial.confirmed = [{keyId:11,modelId:'mock',name:'mock',protocols:['openai-completions']}]
  const host = await startMockHost(origin,initial,{customBalances:[old,main]})
  try {
    await host.flush()
    host.emitSettingsUpdated(); await host.flush()
    host.setCostMeterAvailable(false);host.setCostMeterAvailable(true); await host.flush()
    assert.deepEqual(host.stats.configPatches,[{customBalances:[main]}])
    assert.deepEqual((await host.readState()).costBinding.balance,own(main))
  } finally { await host.close() }
})

test('single fold action follows all, partial, none and filtered state',async()=>{
  const source=await readFile(new URL('../ui/keys.js',import.meta.url),'utf8')
  const state=runInNewContext(source+'\nkeyFoldState')
  const rows=[{id:11},{id:23}]
  const start=state(rows,{})
  assert.equal(start.label,'全部收起')
  const closed=start.toggle()
  assert.deepEqual({...closed},{11:true,23:true})
  assert.equal(state(rows,closed).label,'全部展开')
  const mixed=state(rows,{11:true})
  assert.equal(mixed.label,'全部展开')
  assert.equal(state(rows,mixed.toggle()).allExpanded,true)
  assert.equal(state([],{}).disabled,true)
  assert.deepEqual({...state([rows[1]],{}).toggle()},{23:true})
  assert.equal((source.match(/'aria-controls':'keylist'/g)||[]).length,1)
})
