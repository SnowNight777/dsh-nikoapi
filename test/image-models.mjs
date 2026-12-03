/** Pure catalogue tests: no network, no workspace writes. */
import assert from 'node:assert/strict'
import {
  createCatalogueCache, fixedPerCall, imageCatalogue, isImageModel, normalizeImagePricing, pickImageModel, priceLabel, quotedPerCall,
} from '../lib/image-models.js'
import { downloadImage, normalizeSize } from '../lib/image-client.js'

const fixedRows = [
  { model_name: 'gpt-image-2.6-flare', quota_type: 0, model_price: 0, model_ratio: 37.5, billing_mode: 'tiered_expr',
    billing_expr: 'tier("标准计费", fixed(0.1))', supported_endpoint_types: ['image-generation'], enable_groups: ['生图专用'] },
  { model_name: 'Adobe-gpt-image-2.6-flare', quota_type: 0, model_price: 0, model_ratio: 37.5, billing_mode: 'tiered_expr',
    billing_expr: 'tier("base", fixed(1.5))', supported_endpoint_types: ['image-generation'], enable_groups: ['生图专用'] },
  { model_name: 'usage-billed-image', quota_type: 0, model_price: 0, model_ratio: 2, billing_mode: 'tiered_expr',
    billing_expr: 'tier("t", p * 4 + cc * 5)', supported_endpoint_types: ['image-generation'], enable_groups: ['生图专用'] },
]
const imageGroup = { '生图专用': 0.1 }

const tests = []
const test = (name, work) => tests.push([name, work])

const pricing = [
  { model_name: 'gpt-image-1', quota_type: 1, model_price: 0.04, supported_endpoint_types: ['image-generation'], enable_groups: ['default', 'vip'] },
  { model_name: 'flux-kontext-pro', quota_type: 0, model_price: 0, model_ratio: 2.5, supported_endpoint_types: ['image-generation', 'image-edit'] },
  { model_name: 'gpt-4o', quota_type: 0, model_price: 0, model_ratio: 1, supported_endpoint_types: ['openai'] },
  { model_name: 'no-endpoints', quota_type: 1, model_price: 0.5 },
]

await test('image models are detected by endpoint type or by name', async () => {
  assert.equal(isImageModel('anything', ['image-generation']), true)
  assert.equal(isImageModel('gpt-image-1', []), true)
  assert.equal(isImageModel('flux-dev', []), true)
  assert.equal(isImageModel('gpt-4o', ['openai']), false)
})

await test('the catalogue lists every Key model plus the site image models, image capable first', async () => {
  const rows = imageCatalogue({ modelIds: ['gpt-image-1', 'gpt-4o', 'flux-kontext-pro', 'unknown-model'], pricingRows: pricing, groupRatio: { default: 0.8, vip: 1 }, keyGroup: 'default' })
  assert.deepEqual(rows.map(row => row.id), ['flux-kontext-pro', 'gpt-image-1', 'gpt-4o', 'unknown-model'])
  assert.deepEqual(rows.map(row => row.imageCapable), [true, true, false, false])
})

await test('a site image model missing from the Key list is still offered', async () => {
  const rows = imageCatalogue({ modelIds: [], pricingRows: pricing, groupRatio: { default: 0.8 }, keyGroup: 'default' })
  assert.deepEqual(rows.map(row => row.id), ['flux-kontext-pro', 'gpt-image-1'])
})

await test('a flat price multiplied by the group ratio is the real per-call price', async () => {
  const rows = imageCatalogue({ modelIds: ['gpt-image-1'], pricingRows: pricing, groupRatio: { default: 0.8 }, keyGroup: 'default' })
  const row = rows.find(entry => entry.id === 'gpt-image-1')
  assert.equal(row.billing, 'per-call')
  assert.equal(row.perCall, 0.032)
  assert.equal(row.modelPrice, 0.04)
  assert.equal(priceLabel(row), '¥0.032')
})

await test('a metered model is never reported as free', async () => {
  const rows = imageCatalogue({ modelIds: ['flux-kontext-pro'], pricingRows: pricing, groupRatio: { default: 0.8 }, keyGroup: 'default' })
  assert.equal(rows[0].billing, 'metered')
  assert.equal(rows[0].perCall, null)
  assert.equal(priceLabel(rows[0]), '按量')
  assert.equal(quotedPerCall(rows, 'flux-kontext-pro'), null)
})

await test('a model the price table never lists is still offered, with an unknown price', async () => {
  const models = [
    { id: 'seedream-4.0', endpointTypes: ['image-generation'] },
    { id: 'gpt-image-1', endpointTypes: ['image-generation'] },
  ]
  const rows = imageCatalogue({ models, pricingRows: pricing, groupRatio: { default: 0.8 }, keyGroup: 'default' })
  assert.deepEqual(rows.map(row => row.id), ['flux-kontext-pro', 'gpt-image-1', 'seedream-4.0'])
  const seedream = rows.find(row => row.id === 'seedream-4.0')
  assert.equal(seedream.billing, 'unknown')
  assert.equal(seedream.perCall, null)
  assert.equal(priceLabel(seedream), '按量')
})

await test('the Key\'s own endpoint types decide, not only the price table', async () => {
  const models = [{ id: 'some-brand-new-model', endpointTypes: ['image-edit'] }]
  const rows = imageCatalogue({ models, pricingRows: [], groupRatio: { default: 1 }, keyGroup: 'default' })
  assert.deepEqual(rows.map(row => row.id), ['some-brand-new-model'])
  assert.equal(rows[0].billing, 'unknown')
})

await test('a fixed() expression is a flat per-request CNY price, multiplied only by the group ratio', async () => {
  assert.equal(fixedPerCall('tier("标准计费", fixed(0.1))'), 0.1)
  assert.equal(fixedPerCall("tier('base', fixed(1.5))"), 1.5)
  assert.equal(fixedPerCall('tier("t", p * 4 + cc * 5)'), null)
  assert.equal(fixedPerCall('tier("t", fixed(0.1) + p)'), null)
  assert.equal(fixedPerCall(''), null)

  const rows = imageCatalogue({ models: ['gpt-image-2.6-flare', 'Adobe-gpt-image-2.6-flare', 'usage-billed-image'],
    pricingRows: fixedRows, groupRatio: imageGroup, keyGroup: '生图专用' })
  const byId = Object.fromEntries(rows.map(row => [row.id, row]))
  assert.equal(byId['gpt-image-2.6-flare'].perCall, 0.01)
  assert.equal(byId['gpt-image-2.6-flare'].billing, 'per-call')
  assert.equal(priceLabel(byId['gpt-image-2.6-flare']), '¥0.01')
  assert.equal(byId['Adobe-gpt-image-2.6-flare'].perCall, 0.15)
  assert.equal(byId['usage-billed-image'].perCall, null)
  assert.equal(byId['usage-billed-image'].billing, 'metered')
})

await test('a missing group ratio leaves the per-call price unknown instead of guessing', async () => {
  const rows = imageCatalogue({ modelIds: ['gpt-image-1'], pricingRows: pricing, groupRatio: { other: 2 }, keyGroup: 'default' })
  const row = rows.find(entry => entry.id === 'gpt-image-1')
  assert.equal(row.perCall, null)
  assert.equal(row.billing, 'unknown')
})

await test('the default model survives while it exists, otherwise the first row wins', async () => {
  const rows = imageCatalogue({ modelIds: ['gpt-image-1', 'flux-kontext-pro'], pricingRows: pricing, groupRatio: { default: 1 }, keyGroup: 'default' })
  assert.equal(pickImageModel(rows, 'gpt-image-1'), 'gpt-image-1')
  assert.equal(pickImageModel(rows, 'retired-model'), 'flux-kontext-pro')
  assert.equal(pickImageModel([], 'gpt-image-1'), null)
})

await test('the cache expires and can be cleared', async () => {
  const cache = createCatalogueCache(1000)
  cache.write('k', { rows: [1] }, 1_000)
  assert.deepEqual(cache.read('k', 1_500)?.rows, [1])
  assert.equal(cache.read('k', 2_500), null)
  cache.write('k', { rows: [2] }, 3_000)
  cache.clear('k')
  assert.equal(cache.read('k', 3_000), null)
})

await test('duplicate and malformed price rows are ignored', async () => {
  const map = normalizeImagePricing([
    { model_name: 'dup', quota_type: 1, model_price: 1 },
    { model_name: 'dup', quota_type: 1, model_price: 9 },
    { model_name: '', quota_type: 1, model_price: 1 },
    { model_name: 'neg', quota_type: 1, model_price: -1 },
  ])
  assert.equal(map.size, 2)
  assert.equal(map.get('dup').modelPrice, 1)
  assert.equal(map.get('neg').modelPrice, 0)
})

await test('image sizes pass through arbitrary non-empty values without plugin validation', async () => {
  assert.equal(normalizeSize(undefined), 'auto')
  assert.equal(normalizeSize('auto'), 'auto')
  assert.equal(normalizeSize('  4096x2160  '), '4096x2160')
  assert.equal(normalizeSize('2048x1152'), '2048x1152')
  assert.equal(normalizeSize('1536x1024'), '1536x1024')
})

await test('image downloads accept dynamic public HTTPS hosts and pin the validated address', async () => {
  let requestOptions
  const bytes = Buffer.from('image bytes')
  const downloaded = await downloadImage('https://cdn.dynamic.example/path/image.png?sig=opaque', {
    origin: 'https://nikoapi.example',
    lookup: async hostname => {
      assert.equal(hostname, 'cdn.dynamic.example')
      return [{ address: '93.184.216.34', family: 4 }]
    },
    request(options, callback) {
      requestOptions = options
      const response = {
        statusCode: 200,
        on(event, handler) {
          if (event === 'data') handler(bytes)
          if (event === 'end') handler()
          return this
        },
      }
      callback(response)
      return { on() { return this }, end() {} }
    },
  })
  assert.deepEqual(downloaded, bytes)
  assert.equal(requestOptions.hostname, 'cdn.dynamic.example')
  assert.equal(requestOptions.port, 443)
  assert.equal(requestOptions.path, '/path/image.png?sig=opaque')
  assert.equal(requestOptions.servername, 'cdn.dynamic.example')
  const resolved = await new Promise((resolve, reject) => requestOptions.lookup(requestOptions.hostname, {}, (error, address, family) => error ? reject(error) : resolve({ address, family })))
  assert.deepEqual(resolved, { address: '93.184.216.34', family: 4 })
})

await test('image downloads reject non-HTTPS, credentials, and custom ports', async () => {
  const forbiddenRequest = () => { throw new Error('network request must not happen') }
  for (const url of ['http://cdn.example/image.png', 'https://user:pass@cdn.example/image.png', 'https://cdn.example:8443/image.png']) {
    await assert.rejects(downloadImage(url, { request: forbiddenRequest }), /unsupported image address/)
  }
})

await test('image downloads reject private, local, reserved and mixed DNS answers', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.20.1.1', '192.168.1.1', '169.254.169.254', '224.0.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2001:db8::1']) {
    let requested = false
    await assert.rejects(downloadImage(`https://${address.includes(':') ? `[${address}]` : address}/image.png`, {
      request: () => { requested = true; throw new Error('should not connect') },
    }))
    assert.equal(requested, false, address)
  }
  let mixedRequested = false
  await assert.rejects(downloadImage('https://mixed.example/image.png', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }],
    request: () => { mixedRequested = true; throw new Error('should not connect') },
  }), /exclusively to public addresses/)
  assert.equal(mixedRequested, false)
})

await test('image download has no plugin-level response-size cap and rejects redirects', async () => {
  const bytes = Buffer.alloc(65 * 1024 * 1024, 1)
  const downloaded = await downloadImage('https://cdn.example/image.bin', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    request(_options, callback) {
      const response = {
        statusCode: 200,
        on(event, handler) {
          if (event === 'data') handler(bytes)
          if (event === 'end') handler()
          return this
        },
      }
      callback(response)
      return { on() { return this }, end() {} }
    },
  })
  assert.equal(downloaded.length, 65 * 1024 * 1024)
  await assert.rejects(downloadImage('https://cdn.example/image.png', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    request(_options, callback) {
      callback({ statusCode: 302, resume() {} })
      return { on() { return this }, end() {} }
    },
  }), /could not be downloaded/)
})

let failed = 0
for (const [name, work] of tests) {
  try { await work(); console.log(`ok   ${name}`) }
  catch (error) { failed++; console.error(`FAIL ${name}\n     ${error.message}`) }
}
console.log(`\n${tests.length - failed} passed, ${failed} failed`)
if (failed) process.exitCode = 1
