import test from 'node:test'
import assert from 'node:assert/strict'
import { advertised, measureLine, planLines, address } from '../lib/lines.js'
import { emptyState, mergeState } from '../lib/state.js'

const site = 'https://nikoapi.xyz'
const custom = 'https://media.example'
const official = advertised(site, {apiInfo: [{url:'https://a.example/v1', route:'A'},{url:'javascript:bad'}]})
test('explicit consent is scoped to the operation and exact normalized target', () => {
  assert.equal(official.length, 2)
  const draft = { chat: site, image: 'https://a.example', video: custom, custom: [{url:custom+'/v1'}] }
  for (const confirm of [{image:custom}, {video:custom+'.other'}]) assert.throws(() => planLines({}, {...draft,confirm},site,official))
  const lines = planLines({}, {...draft,confirm:{video:custom}},site,official)
  const saved = mergeState({...emptyState(),lines})
  assert.equal(saved.lines.video,custom)
  assert.equal(saved.lines.chat,null)
  assert.equal(saved.lines.image,'https://a.example')
  assert.equal(mergeState({...saved, lines:{...lines, approved:{}}}).lines.video,null)
  assert.equal(mergeState({version:5}).lines.chat,null)
  for (const url of ['http://insecure.example','https://x:y@a.example','https://a.example/test','https://a.example/?token=bad']) assert.throws(()=>address(url))
})
test('latency only contacts a public status endpoint, without credentials and redirects',async()=>{
  const result = await measureLine(custom,async (url,opts)=>{
    assert.equal(url,custom+'/api/status')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.headers,undefined)
    return new Response(null,{status:403})
  })
  assert.equal(result.reachable,false)
})
