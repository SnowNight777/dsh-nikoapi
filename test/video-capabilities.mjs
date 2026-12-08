import assert from 'node:assert/strict'
import { videoCapabilities } from '../lib/video-capabilities.js'
import { normalizeVideoRequest, VideoError } from '../lib/video-client.js'

assert.deepEqual(videoCapabilities('seedance-2.5').resolutions, ['480p', '720p', '1080p'])
assert.equal(videoCapabilities('seedance-2.5').maxReferenceImages, 30)
assert.equal(videoCapabilities('seedance-2.5-flash').maxReferenceImages, 10)
assert.deepEqual(videoCapabilities('kling-v4.0').resolutions, ['720p', '1080p', '4k'])
assert.equal(videoCapabilities('kling-v4.0').durations.text.at(-1), 30)
assert.equal(videoCapabilities('future-model'), null)

const accepted = normalizeVideoRequest({ model: 'seedance-2.5', prompt: 'test', resolution: '480p', seconds: 30, referenceMode: 'references', referenceImages: ['data:image/jpeg;base64,AA=='] })
assert.equal(accepted.payload.resolution, '480p')
assert.equal(accepted.payload.seconds, '30')
const manyRefs = normalizeVideoRequest({ model: 'seedance-2.5', prompt: 'many refs', seconds: 30, referenceMode: 'references', referenceImages: Array(30).fill('data:image/jpeg;base64,AA==') })
assert.equal(manyRefs.referencesCount, 30)
assert.throws(() => normalizeVideoRequest({ model: 'seedance-2.5', prompt: 'too many', seconds: 30, referenceMode: 'references', referenceImages: Array(31).fill('data:image/jpeg;base64,AA==') }), error => error.code === 'bad_input')
assert.throws(() => normalizeVideoRequest({ model: 'seedance-2.5', prompt: 'test', resolution: '4k' }), error => error.code === 'bad_input')
const unknown = normalizeVideoRequest({ model: 'future-model', prompt: 'test', resolution: 'custom-6k', seconds: 37 })
assert.equal(unknown.payload.model, 'future-model')
assert.equal(unknown.payload.resolution, 'custom-6k')
assert.equal(unknown.payload.seconds, '37')
const unknownMany = normalizeVideoRequest({ model: 'future-model', prompt: 'unknown refs', seconds: 37, referenceMode: 'references', referenceImages: Array(31).fill('data:image/jpeg;base64,AA==') })
assert.equal(unknownMany.referencesCount, 31)
console.log('video capability registry: 15 checks passed')
