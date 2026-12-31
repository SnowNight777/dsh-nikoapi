import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'

const src=await readFile(new URL('../ui/history.js',import.meta.url),'utf8')
const {trendWindow,trendPaths,trendChange}=runInNewContext(src+'\n;({trendWindow,trendPaths,trendChange})')
const p=(at,base,ratio,reason)=>({at,base,ratio,reason})
test('uses each observation’s actual multiplier; carries only the opening state, never a backfilled current ratio',()=>{
  const d=trendWindow([p(1,10,1.1,'baseline'),p(3,10,0.8,'ratio'),p(5,15,0.8,'price')],2,6)
  assert.equal(d.first,11);assert.equal(d.min,8);assert.equal(d.last,12);assert.equal(d.moves.length,2)
  assert.equal(trendPaths(d,n=>n,n=>n).paths[0].d,'M2 11 H3 V8 H5 V12 H6')
})
test('missing observations, removal, unit switches and resumption never form a continuous price',()=>{
  const d=trendWindow([p(10,5,1,'baseline'),p(11,null,null,'gap'),p(13,4,2,'resume'),p(16,6,1,'unit_change'),p(17,null,null,'removed')],8,20)
  assert.equal(d.first,null);assert.equal(d.last,null);assert.equal(d.min,5);assert.equal(d.moves.length,0);assert.equal(d.comparable,false)
  const paths=trendPaths(d,n=>n,n=>n)
  assert.equal(paths.paths.length,3);assert.equal(paths.gaps.length,2)
  assert.equal(trendChange(null,1),'不可比');assert.equal(trendChange(0,3),'+3')
  assert.equal(trendWindow([p(2,null,null,'gap')],3,4).min,null)
})
