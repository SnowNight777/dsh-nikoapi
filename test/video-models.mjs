import assert from 'node:assert/strict'
import { priceVideoModels, estimateVideoPrice, priceFingerprint } from '../lib/video-models.js'

const ratio = { '视频专用': 1 }
const models = [
  { id: 'veo-3.1-fast', name: 'Veo Fast', price: null },
  { id: 'seedance-2.5', name: 'Seedance', price: null },
  { id: 'kling-v4.0', name: 'Kling', price: null },
  { id: 'not-listed', name: 'Unpriced', price: null },
]
const prices = [
  { model_name: 'veo-3.1-fast', enable_groups: ['视频专用'], billing_mode: 'tiered_expr', billing_expr: 'u("resolution") == "720p" ? tier("720p", u("videos") * 0.6) : u("resolution") == "1080p" ? tier("1080p", u("videos") * 0.6) : tier("4k", u("videos") * 1.2)', billing_usage_schema: { videos: { type: 'number', unit: 'count', unitLabel: { zh: '次' } }, resolution: { enum: ['720p', '1080p', '4k'] } } },
  { model_name: 'seedance-2.5', enable_groups: ['视频专用'], billing_mode: 'tiered_expr', billing_expr: 'u("resolution") == "480p" ? tier("480p", u("seconds") * 0.3) : u("resolution") == "720p" ? tier("720p", u("seconds") * 0.6) : tier("1080p", u("seconds") * 1.2)', billing_usage_schema: { seconds: { type: 'number', unit: 'second', unitLabel: { zh: '秒' } }, resolution: { enum: ['480p', '720p', '1080p'] } } },
  { model_name: 'kling-v4.0', enable_groups: ['视频专用'], billing_mode: 'tiered_expr', billing_expr: 'tier("base", fixed(0.2))' },
]
const priced = priceVideoModels({ models, pricingRows: prices, groupRatio: ratio, keyGroup: '视频专用' })
const byId = Object.fromEntries(priced.map(row => [row.id, row]))
assert.equal(byId['veo-3.1-fast'].priceLabel, '720p ¥0.60/次 · 1080p ¥0.60/次 · 4K ¥1.20/次')
assert.equal(byId['veo-3.1-fast'].priceDetail, '720p：¥0.60/次（价格表单位）；1080p：¥0.60/次（价格表单位）；4K：¥1.20/次（价格表单位）')
assert.equal(byId['seedance-2.5'].priceLabel, '480p ¥0.30/秒 · 720p ¥0.60/秒 · 1080p ¥1.20/秒')
assert.equal(byId['seedance-2.5'].priceDetail, '480p：¥0.30/秒（价格表单位）；720p：¥0.60/秒（价格表单位）；1080p：¥1.20/秒（价格表单位）')
assert.equal(byId['kling-v4.0'].priceLabel, '¥0.20/次')
assert.equal(byId['not-listed'].priceLabel, '价格未知')
const wrappedBilling = priceVideoModels({ models: [{ id: 'wrapped' }], pricingRows: [{ model_name: 'wrapped', enable_groups: ['视频专用'], billing_expr: 'tier("720p", u("videos") * 0.6) * 2', billing_usage_schema: { videos: { type: 'number', unit: 'count' }, resolution: { enum: ['720p'] } } }], groupRatio: ratio, keyGroup: '视频专用' })
assert.equal(wrappedBilling[0].priceLabel, '价格未知', 'unsupported wrappers must not underquote')
const fingerprint1 = priceFingerprint({ modelId: 'veo-3.1-fast', pricingRows: prices, groupRatio: ratio, keyGroup: '视频专用' })
const fingerprint2 = priceFingerprint({ modelId: 'veo-3.1-fast', pricingRows: prices, groupRatio: { '视频专用': 0.5 }, keyGroup: '视频专用' })
assert.notEqual(fingerprint1, fingerprint2, 'group/tariff changes invalidate a quote')
const scaled = priceVideoModels({ models: [models[0]], pricingRows: prices, groupRatio: { '视频专用': 0.5 }, keyGroup: '视频专用' })
assert.equal(scaled[0].priceLabel, '720p ¥0.30/次 · 1080p ¥0.30/次 · 4K ¥0.60/次')
const auto = priceVideoModels({ models: [models[0]], pricingRows: prices, groupRatio: { '视频专用': 1, 'default': 0.5 }, keyGroup: 'auto', autoGroups: ['视频专用', 'default'] })
assert.equal(auto[0].priceLabel, '720p ¥0.60/次 · 1080p ¥0.60/次 · 4K ¥1.20/次')
const wrongGroup = priceVideoModels({ models: [models[0]], pricingRows: prices, groupRatio: { default: 1 }, keyGroup: 'default' })
assert.equal(wrongGroup[0].priceLabel, '价格未知')
const futureModel = priceVideoModels({ models: [{ id: 'future-video' }], pricingRows: [{ model_name: 'future-video', enable_groups: ['视频专用'], billing_expr: 'tier("base", u("duration") * 0.045)', billing_usage_schema: { duration: { type: 'number', unit: 'second' } } }], groupRatio: ratio, keyGroup: '视频专用' })
assert.equal(futureModel[0].priceLabel, '¥0.05/秒', 'future model should be priced from unit metadata, without model-name special cases')
const unsupportedUnit = priceVideoModels({ models: [{ id: 'future-unknown' }], pricingRows: [{ model_name: 'future-unknown', enable_groups: ['视频专用'], billing_expr: 'tier("base", u("frames") * 3)', billing_usage_schema: { frames: { type: 'number', unit: 'frame' } } }], groupRatio: ratio, keyGroup: '视频专用' })
assert.equal(unsupportedUnit[0].priceLabel, '价格未知')
const estimateVeo = estimateVideoPrice({ modelId: 'veo-3.1-fast', resolution: '720p', seconds: 4, pricingRows: prices, groupRatio: ratio, keyGroup: '视频专用' })
assert.deepEqual(estimateVeo, { known: true, label: '约 ¥0.60', detail: '价格表单位：¥0.60/次 × 1 次（720p），预计总费用 ¥0.60。' })
const estimateSeedance = estimateVideoPrice({ modelId: 'seedance-2.5', resolution: '720p', seconds: 4, pricingRows: prices, groupRatio: ratio, keyGroup: '视频专用' })
assert.equal(estimateSeedance.label, '约 ¥2.40')
assert.match(estimateSeedance.detail, /¥0.60\/秒 × 4 秒/)
const unknownEstimate = estimateVideoPrice({ modelId: 'not-listed', resolution: '720p', seconds: 4, pricingRows: prices, groupRatio: ratio, keyGroup: '视频专用' })
assert.equal(unknownEstimate.known, false)
const badUnitEstimate = estimateVideoPrice({ modelId: 'future-unknown', resolution: '720p', seconds: 4, pricingRows: [{ model_name: 'future-unknown', enable_groups: ['视频专用'], billing_expr: 'tier("base", u("frames") * 3)', billing_usage_schema: { frames: { type: 'number', unit: 'frame' } } }], groupRatio: ratio, keyGroup: '视频专用' })
assert.equal(badUnitEstimate.known, false)
console.log('video-models: 13 passed, 0 failed')
