import assert from 'node:assert/strict'
import { createVideoToolDefinitions, installVideoTools } from '../lib/video-tool.js'
import { defineTool } from '../lib/tool-definition.js'

const calls = []
const definitions = createVideoToolDefinitions(defineTool, {
  async estimate(args) { calls.push(['estimate', args]); return { quoteId: 'quote-1', expiresAt: 'later', model: 'veo', requiresOrderConfirmation: args.referenceImagePaths?.length > 1 && !args.referenceOrderConfirmed, params: { referenceOrder: (args.referenceImagePaths ?? []).map((path, index) => ({ position: index + 1, filename: path.split(/[\\/]/).at(-1) })) }, estimate: { known: true, label: '约 ¥2.40', detail: '¥0.60/秒 × 4 秒' } } },
  async submit(args) {
    calls.push(['submit', args])
    if (!args.confirmed) return { requiresConfirmation: true, quoteId: 'quote-1', expiresAt: 'later', model: 'veo', params: {}, estimate: { known: true, label: '约 ¥2.40' } }
    return { task: { id: 'task-1', status: 'queued' }, estimate: { known: true, label: '约 ¥2.40' } }
  },
  async status(args) { calls.push(['status', args]); return { id: args.id, status: 'completed' } },
  async download(args) { calls.push(['download', args]); return { file: 'D:/output/视频/file.mp4', elapsedMs: 30000, actualCost: { amount: 2.4, currency: 'CNY' } } },
})
assert.deepEqual(definitions.map(row => row.name), ['nikoapi_video_estimate', 'nikoapi_video_submit', 'nikoapi_video_status', 'nikoapi_video_result'])
assert.equal(definitions[0].parameters.type, 'object')
assert.deepEqual(definitions[0].parameters.required, ['prompt'])
assert.deepEqual(definitions[1].parameters.required, ['prompt'])
assert.deepEqual(definitions[0].output.schema.required, ['content'])
assert.match(definitions[0].description, /never submit/i)
assert.match(definitions[1].description, /wait for explicit cost confirmation in a later user turn/i)
assert.equal(definitions[0].parameters.properties.referenceImagePaths.maxItems, undefined)
assert.match(definitions[0].parameters.properties.referenceImagePaths.description, /without a model-specific count limit/)
assert.equal(definitions[0].parameters.properties.referenceImagePaths.items.type, 'string')
assert.deepEqual(definitions[0].parameters.properties.referenceMode.enum, ['none', 'start_end', 'references', 'edit', 'extend'])
assert.deepEqual(definitions[0].parameters.properties.ratio.enum, ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
assert.equal(definitions[0].parameters.properties.referenceAudioPaths.items.type, 'string')
assert.equal(definitions[0].parameters.properties.generateAudio.type, 'boolean')
assert.equal(definitions[0].parameters.properties.watermark.type, 'boolean')
assert.match(definitions[0].description, /HappyWan.*referenceMode/i)
assert.match(definitions[0].parameters.properties.referenceVideos.description, /HappyWan requires original local MP4\/MOV files/i)
assert.match(definitions[0].parameters.properties.referenceVideoSeconds.description, /HappyWan rejects this/i)
assert.match(definitions[2].description, /never submits another generation/i)
const estimate = JSON.parse((await definitions[0].execute({ prompt: 'A cat' })).content[0].text)
assert.equal(estimate.estimate.label, '约 ¥2.40')
const ordered = JSON.parse((await definitions[0].execute({ prompt: 'A cat', referenceMode: 'start_end', referenceImagePaths: ['C:/attachment/first.png', 'C:/attachment/last.png'] })).content[0].text)
assert.equal(ordered.requiresOrderConfirmation, true)
assert.deepEqual(ordered.params.referenceOrder.map(row => row.filename), ['first.png', 'last.png'])
const first = JSON.parse((await definitions[1].execute({ prompt: 'A cat' }, {})).content[0].text)
assert.equal(first.requiresConfirmation, true)
assert.equal(first.quoteId, 'quote-1')
const submitted = JSON.parse((await definitions[1].execute({ prompt: 'A cat', quoteId: 'quote-1', confirmed: true }, {})).content[0].text)
assert.equal(submitted.task.id, 'task-1')
await assert.rejects(definitions[1].execute({}, {}), /prompt is required/)
await assert.rejects(definitions[1].execute({ prompt: 'A cat', referenceImage: 'secret-path' }, {}), /not supported/)
const report = JSON.parse((await definitions[2].execute({ id: 'task-1' }, {})).content[0].text)
assert.equal(report.status, 'completed')
const result = JSON.parse((await definitions[3].execute({ id: 'task-1' }, {})).content[0].text)
assert.equal(result.elapsedMs, 30000)
assert.equal(result.actualCost.amount, 2.4)
assert.deepEqual(calls.map(row => row[0]), ['estimate', 'estimate', 'submit', 'submit', 'status', 'download'])

const registered = []
const ops = { estimate: async () => ({}), submit: async () => ({}), status: async () => ({}), download: async () => ({}) }
const installed = installVideoTools({ loadDefineTool: async () => defineTool,
  createDefinitions: factory => createVideoToolDefinitions(factory, ops),
  register: value => { registered.push(value); return () => registered.splice(registered.indexOf(value), 1) },
})
await installed.ready
assert.equal(registered.length, 4)
installed.dispose()
assert.equal(registered.length, 0)
const partial = []
const failedInstall = installVideoTools({ loadDefineTool: async () => defineTool,
  createDefinitions: factory => createVideoToolDefinitions(factory, ops),
  register: value => { if (partial.length === 1) throw new Error('registration failed'); partial.push(value); return () => partial.splice(partial.indexOf(value), 1) },
})
await failedInstall.ready
assert.equal(partial.length, 0, 'partial registration is rolled back')
console.log('video tool estimate/confirmation/report checks passed')
