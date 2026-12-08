import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createVideoClient, MAX_REFERENCE_BYTES, MAX_UPSTREAM_ERROR_BYTES, normalizeSiteOrigin, normalizeVideoRequest, saveVideo, VideoError } from '../lib/video-client.js'

const tests = []
const test = (name, run) => tests.push([name, run])
const ref = `data:image/jpeg;base64,${Buffer.alloc(32, 7).toString('base64')}`

await test('site origin accepts HTTPS and loopback only', () => {
  assert.equal(normalizeSiteOrigin('https://nikoapi.xyz/'), 'https://nikoapi.xyz')
  assert.equal(normalizeSiteOrigin('http://localhost:4100'), 'http://localhost:4100')
  for (const value of ['http://remote.example', 'https://user:secret@nikoapi.xyz', 'https://nikoapi.xyz/path', 'https://nikoapi.xyz/?x=1']) {
    assert.throws(() => normalizeSiteOrigin(value), error => error instanceof VideoError && error.code === 'bad_input')
  }
})

await test('video payload handles text, ordered start/end frames and references mode', () => {
  const text = normalizeVideoRequest({ model: 'veo-3.1-fast', prompt: 'A cat', seconds: 8 })
  assert.deepEqual(text.payload, { model: 'veo-3.1-fast', prompt: 'A cat', seconds: '8', resolution: '720p', size: '1280x720' })
  const frames = normalizeVideoRequest({ model: 'veo-3.1-fast', prompt: 'Animate', seconds: 6, referenceMode: 'start_end', referenceImages: [ref, ref], aspect: 'portrait', resolution: '1080p' })
  assert.equal(frames.payload.seconds, '6')
  assert.deepEqual(frames.payload.input_reference, [ref, ref])
  assert.equal(frames.payload.size, '720x1280')
  const references = normalizeVideoRequest({ model: 'veo-3.1-fast', prompt: 'Style', seconds: 8, referenceMode: 'references', referenceImages: [ref, ref, ref] })
  assert.equal(references.payload.seconds, '8')
  assert.deepEqual(references.payload.reference_images, [ref, ref, ref])
  const unknownModel = normalizeVideoRequest({ model: 'future-model', prompt: 'test', resolution: '6k', seconds: 37 })
  assert.equal(unknownModel.payload.model, 'future-model')
  assert.equal(unknownModel.payload.resolution, '6k')
  assert.equal(unknownModel.payload.seconds, '37')
  for (const input of [
    { model: '', prompt: 'x' }, { model: 'veo-3.1-fast', prompt: '' },
    { model: 'veo-3.1-fast', prompt: 'x', referenceMode: 'start_end', referenceImages: [] },
    { model: 'veo-3.1-fast', prompt: 'x', referenceMode: 'none', referenceImages: [ref] },
    { model: 'veo-3.1-fast', prompt: 'x', referenceMode: 'references', referenceImages: [ref], seconds: 6 },
    { model: 'veo-3.1-fast', prompt: 'x', aspect: 'square' }, { model: 'veo-3.1-fast', prompt: 'x', resolution: '1440p' },
    { model: 'veo-3.1-fast', prompt: 'x', referenceMode: 'other' },
    { model: 'veo-3.1-fast', prompt: 'x', referenceImages: [`data:image/jpeg;base64,${Buffer.alloc(MAX_REFERENCE_BYTES + 1).toString('base64')}`] },
  ]) assert.throws(() => normalizeVideoRequest(input), error => error instanceof VideoError && error.code === 'bad_input')
})

await test('API client lists models, submits, polls and downloads using the selected Key', async () => {
  const calls = []
  const binary = Buffer.from('mock-video')
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    if (String(url).endsWith('/v1/models')) return new Response(JSON.stringify({ data: [{ id: 'veo-3.1-fast' }, { id: 'veo-3.1-fast' }, { id: 'veo-3.1-lite', name: 'Quality' }] }), { status: 200 })
    if (String(url).endsWith('/v1/videos') && init.method === 'POST') return new Response(JSON.stringify({ data: { id: 'task-1', status: 'queued' } }), { status: 200 })
    if (String(url).endsWith('/v1/videos/task-1')) return new Response(JSON.stringify({ data: { status: 'completed', progress: 100, expires_at: '2026-12-03T00:00:00Z', actual_cost: 0.17, actual_cost_currency: 'CNY' } }), { status: 200 })
    if (String(url).endsWith('/v1/videos/task-1/content')) return new Response(binary, { status: 200, headers: { 'content-type': 'video/mp4' } })
    return new Response('{}', { status: 404 })
  }
  const client = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch })
  assert.deepEqual(await client.listModels('secret-key'), [{ id: 'veo-3.1-fast', name: 'veo-3.1-fast', price: null }, { id: 'veo-3.1-lite', name: 'Quality', price: null }])
  const submitted = await client.submit('secret-key', { model: 'veo-3.1-fast', prompt: 'Test', seconds: 4 })
  assert.equal(submitted.id, 'task-1'); assert.equal(submitted.status, 'queued')
  const status = await client.status('secret-key', 'task-1')
  assert.equal(status.status, 'completed'); assert.equal(status.progress, 100); assert.deepEqual(status.actualCost, { amount: 0.17, currency: 'CNY' })
  assert.deepEqual(await client.content('secret-key', 'task-1'), binary)
  assert.ok(calls.every(row => row.init.headers?.authorization === 'Bearer secret-key'))
  const sent = JSON.parse(calls.find(row => row.url.endsWith('/v1/videos') && row.init.method === 'POST').init.body)
  assert.deepEqual(sent, { model: 'veo-3.1-fast', prompt: 'Test', seconds: '4', resolution: '720p', size: '1280x720' })
  assert.equal(calls.some(row => row.url.includes('secret-key')), false)
})

await test('HTTP errors expose bounded safe upstream reasons instead of only the status', async () => {
  const client = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch: async () => new Response(JSON.stringify({
    error: { message: 'resolution 1440p is not supported', code: 'invalid_resolution' },
  }), { status: 400, headers: { 'content-type': 'application/json' } }) })
  await assert.rejects(client.submit('secret-key', { model: 'veo-3.1-fast', prompt: 'Test' }), error => {
    assert.ok(error instanceof VideoError)
    assert.equal(error.status, 400)
    assert.equal(error.code, 'upstream')
    assert.match(error.message, /HTTP 400/)
    assert.match(error.message, /invalid_resolution/)
    assert.match(error.message, /1440p is not supported/)
    return true
  })
})

await test('plain-text upstream details are redacted and clipped; oversized bodies are ignored', async () => {
  const plain = 'invalid image; Authorization: Bearer sk-live-abcdefghijklmnop; api_key=top-secret-123; data:image/png;base64,AAAA'
  const client = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch: async () => new Response(plain, { status: 400, headers: { 'content-type': 'text/plain' } }) })
  await assert.rejects(client.submit('secret-key', { model: 'veo-3.1-fast', prompt: 'Test' }), error => {
    assert.match(error.message, /invalid image/)
    for (const secret of ['sk-live-abcdefghijklmnop', 'top-secret-123', 'AAAA']) assert.equal(error.message.includes(secret), false)
    assert.match(error.message, /redacted|omitted/)
    return true
  })

  const huge = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch: async () => new Response(`reason:${'x'.repeat(MAX_UPSTREAM_ERROR_BYTES + 32)}`, { status: 400, headers: { 'content-type': 'text/plain' } }) })
  await assert.rejects(huge.submit('secret-key', { model: 'veo-3.1-fast', prompt: 'Test' }), error => {
    assert.equal(error.message, 'video service returned HTTP 400')
    assert.ok(error.message.length < 100)
    return true
  })
})

await test('success-status error envelopes retain their safe reason', async () => {
  const client = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch: async () => new Response(JSON.stringify({ success: false, message: 'The selected model is unavailable' }), { status: 200 }) })
  await assert.rejects(client.submit('secret-key', { model: 'veo-3.1-fast', prompt: 'Test' }), error => /selected model is unavailable/.test(error.message))
})

await test('video status preserves upstream failure reason and maps task to failed', async () => {
  const client = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch: async () => new Response(JSON.stringify({ data: {
    status: 'in_progress', error: { code: 'generation_rejected', message: 'reference frame is invalid' },
  } }), { status: 200 }) })
  const status = await client.status('secret-key', 'task-1')
  assert.equal(status.status, 'failed')
  assert.match(status.error, /generation_rejected/)
  assert.match(status.error, /reference frame is invalid/)
})

await test('video download refuses an unbounded non-streaming response before allocation', async () => {
  let allocated = false
  const client = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch: async () => ({ ok: true, headers: { get: () => null }, body: null, async arrayBuffer() { allocated = true; return Buffer.from('unbounded') } }) })
  await assert.rejects(client.content('secret-key', 'task-1'), error => error.code === 'upstream')
  assert.equal(allocated, false)
})

await test('video task with missing upstream ID is marked submission-unknown without retry', async () => {
  const calls = []
  const client = createVideoClient({ baseUrl: 'https://nikoapi.xyz', fetch: async (url, init = {}) => {
    calls.push({ url: String(url), init })
    if (String(url).endsWith('/v1/videos')) return new Response(JSON.stringify({ data: { status: 'queued' } }), { status: 200 })
    return new Response(JSON.stringify({ data: [] }), { status: 200 })
  } })
  await assert.rejects(client.submit('secret-key', { model: 'veo-3.1-fast', prompt: 'x' }), error => error.code === 'submission_unknown')
  assert.equal(calls.filter(row => row.init.method === 'POST').length, 1)
})

await test('video downloader saves only under a Videos folder and never overwrites', async () => {
  const base = await mkdtemp(join(tmpdir(), 'nikoapi-video-'))
  try {
    const target = await saveVideo(Buffer.from('mp4'), { dir: base, taskId: 'task-7', at: new Date('2026-01-02T03:04:05Z') })
    assert.match(target, /[\\/]视频[\\/]nikoapi-2026-01-02T03-04-05-task-7\.mp4$/)
    assert.equal((await readFile(target)).toString(), 'mp4')
    await assert.rejects(saveVideo(Buffer.from('overwrite'), { dir: base, taskId: 'task-7', at: new Date('2026-01-02T03:04:05Z') }))
  } finally { await rm(base, { recursive: true, force: true }) }
})

let failed = 0
for (const [name, run] of tests) {
  try { await run(); console.log(`ok   ${name}`) }
  catch (error) { failed++; console.error(`FAIL ${name}\n     ${error?.stack ?? error}`) }
}
console.log(`\n${tests.length - failed} passed, ${failed} failed`)
if (failed) process.exitCode = 1
