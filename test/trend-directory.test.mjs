import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {decodeHistory} from '../lib/public-schema.js'
const ui=name=>readFileSync(new URL('../ui/'+name+'.js',import.meta.url),'utf8')
const {trendDirectory,trendWindow}=runInNewContext(ui('history')+'\n;({trendDirectory,trendWindow})')
const stale=runInNewContext(ui('section')+'\n;historyStale')
const groups=['海外国模-openai协议','国模-海外自部署'],models=['deepseek-v4.1-flash','deepseek-v4.1-flash-1214']
test('select unpriced members in both groups without borrowing a different curve; keep old series',()=>{
  const history={groups:{groups:groups.map(id=>({id,models}))},prices:{series:[{group:groups[0],model:'delisted',field:'p'},{group:groups[1],model:'',field:'ratio'}]}}
  for(const g of groups)for(const m of models){const r=trendDirectory(history,false,g,m);assert.equal(r.gid,g);assert.equal(r.mid,m);assert.equal(r.fields.length,0)}
  assert.equal(trendDirectory(history,false,groups[0],'delisted').fields.length,1)
  assert.equal(trendDirectory(history,true,groups[1],'').fields[0].field,'ratio')
})
test('stale after 45 min measured from publication time, not download time',()=>{assert.equal(stale(1000,2701000),false);assert.equal(stale(1000,2701001),true);assert.equal(stale(null,9999999),false)})
test('v1 series use the group ratio only once; reject contradictory time factors',()=>{
  const site='https://nikoapi.xyz',at=Date.parse('2026-12-31T10:00:00+08:00'),head={schemaVersion:1,site,generatedAt:at},point={at,base:2,ratio:3,rawBase:1,finalPrice:6,timeFactor:2,reason:'baseline',schedule:[[9,12,1,5,2,1]]}
  const data={metadata:{...head,files:Object.fromEntries(['prices-30d.json','changes-30d.json','groups.json'].map(n=>[n,'0'.repeat(64)]))},prices:{...head,series:[{group:'a',model:'m',unit:'USD',field:'p',points:[point]}]},groups:{...head,groups:[{id:'a',models:['m'],ratio:3}]},changes:{...head,changes:[]}}
  assert.equal(decodeHistory(data,site).events.length,0);assert.equal(trendWindow([point],at-1,at).last,6);point.finalPrice=3;assert.throws(()=>decodeHistory(data,site))
})
