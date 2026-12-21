import assert from 'node:assert/strict'
import { priceVideoModels, estimateVideoPrice, priceFingerprint, videoPriceNeedsRefresh } from '../lib/video-models.js'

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
// A row publishing `billing_plugin_variants` carries the real tariff in the variant: the site's
// model-level expression is then only a placeholder (NikoAPI ships a zero tier for happywan).
const happySchema = {
  input_seconds: { type: 'number', unit: 'second', description: { zh: '参考视频单价' } },
  seconds: { type: 'number', unit: 'second', description: { zh: '视频生成单价' } },
  resolution: { enum: ['480p', '720p', '1080p'] },
}
const happyVariant = {
  plugin_key: 'opendesign-happywan', plugin_name: 'OpenDesign · HappyWan', billing_mode: 'tiered_expr',
  billing_expr: 'u("resolution") == "480p" ? tier("480p", u("input_seconds") * 0.05 + u("seconds") * 0.05) : u("resolution") == "720p" ? tier("720p", u("input_seconds") * 0.06 + u("seconds") * 0.06) : tier("1080p", u("input_seconds") * 0.07 + u("seconds") * 0.07)',
  billing_usage_schema: happySchema,
}
const happyRow = {
  model_name: 'happywan', enable_groups: ['视频专用'], billing_mode: 'tiered_expr',
  billing_expr: 'tier("base", u("input_seconds") * 0 + u("seconds") * 0)',
  billing_usage_schema: happySchema, billing_plugin_variants: [happyVariant],
}
const happyPrice = priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [happyRow], groupRatio: ratio, keyGroup: '视频专用' })[0]
assert.equal(happyPrice.priceLabel, '480p ¥0.05/秒 · 720p ¥0.06/秒 · 1080p ¥0.07/秒')
assert.equal(happyPrice.priceDetail, '480p：视频生成单价 ¥0.05/秒 + 参考视频单价 ¥0.05/秒（价格表单位）；720p：视频生成单价 ¥0.06/秒 + 参考视频单价 ¥0.06/秒（价格表单位）；1080p：视频生成单价 ¥0.07/秒 + 参考视频单价 ¥0.07/秒（价格表单位）')
// This plugin only sends images, never a reference video, so input_seconds is zero for its requests.
const happyEstimate = estimateVideoPrice({ modelId: 'happywan', resolution: '1080p', seconds: 5, pricingRows: [happyRow], groupRatio: ratio, keyGroup: '视频专用' })
assert.equal(happyEstimate.label, '约 ¥0.35')
assert.match(happyEstimate.detail, /视频生成单价 ¥0.07\/秒 × 5 秒 \+ 参考视频单价 ¥0.07\/秒 × 0 秒/)
// Group ratio applies to every component, and the zero placeholder is never quoted.
const happyScaled = estimateVideoPrice({ modelId: 'happywan', resolution: '480p', seconds: 10, pricingRows: [happyRow], groupRatio: { '视频专用': 0.5 }, keyGroup: '视频专用' })
assert.equal(happyScaled.label, '约 ¥0.25', 'raw 0.05×10×0.5, rounded once at the end')
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [happyRow], groupRatio: { default: 1 }, keyGroup: 'default' })[0].priceLabel, '价格未知', 'a variant must still respect the Key group')
// The request does not tell the client which server-side billing plugin will charge it: two
// variants that disagree (or any variant we cannot parse) leave the model unpriced.
const otherVariant = { ...happyVariant, plugin_key: 'other', billing_expr: 'tier("base", u("seconds") * 0.5)' }
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [{ ...happyRow, billing_plugin_variants: [happyVariant, otherVariant] }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '价格未知')
assert.equal(estimateVideoPrice({ modelId: 'happywan', resolution: '480p', seconds: 5, pricingRows: [{ ...happyRow, billing_plugin_variants: [happyVariant, otherVariant] }], groupRatio: ratio, keyGroup: '视频专用' }).known, false)
const unsupportedVariant = { ...happyVariant, billing_expr: 'tier("base", u("seconds") * 0.05) * 2' }
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [{ ...happyRow, billing_plugin_variants: [unsupportedVariant] }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '价格未知', 'must not fall back to the zero placeholder when the variant is unparseable')
const ratioVariant = { ...happyVariant, billing_mode: 'ratio', billing_expr: '' }
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [{ ...happyRow, billing_plugin_variants: [ratioVariant] }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '价格未知')
// Identical plans under different plugin keys stay priced; a variant's own schema wins over the row's.
const samePlan = { ...happyVariant, plugin_key: 'same-plan-copy', billing_expr: 'u("resolution") == "480p" ? tier("480p", u("seconds") * 0.05 + u("input_seconds") * 0.05) : u("resolution") == "720p" ? tier("720p", u("seconds") * 0.06 + u("input_seconds") * 0.06) : tier("1080p", u("seconds") * 0.07 + u("input_seconds") * 0.07)' }
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [{ ...happyRow, billing_plugin_variants: [happyVariant, samePlan] }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '480p ¥0.05/秒 · 720p ¥0.06/秒 · 1080p ¥0.07/秒')
const variantSchemaRow = { model_name: 'happywan', enable_groups: ['视频专用'], billing_expr: 'tier("base", fixed(0))', billing_plugin_variants: [{ ...happyVariant, billing_usage_schema: undefined }], billing_usage_schema: happySchema }
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [variantSchemaRow], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '480p ¥0.05/秒 · 720p ¥0.06/秒 · 1080p ¥0.07/秒', 'schema falls back to the row when the variant omits it')
// A usage expression whose every coefficient is zero is a placeholder, not a free tier: never quote ¥0.00 from it.
for (const billingExpr of ['tier("base", u("seconds") * 0)', 'tier("base", u("input_seconds") * 0 + u("seconds") * 0)']) {
  assert.equal(priceVideoModels({ models: [{ id: 'zero' }], pricingRows: [{ model_name: 'zero', enable_groups: ['视频专用'], billing_expr: billingExpr, billing_usage_schema: happySchema }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '价格未知')
  assert.equal(estimateVideoPrice({ modelId: 'zero', resolution: '480p', seconds: 5, pricingRows: [{ model_name: 'zero', enable_groups: ['视频专用'], billing_expr: billingExpr, billing_usage_schema: happySchema }], groupRatio: ratio, keyGroup: '视频专用' }).known, false)
}
// Seedance-style rows carry their full expression both at row level and as a variant; both quote the same.
const seedVariantRow = { ...prices[1], billing_plugin_variants: [{ plugin_key: 'sd25_video', plugin_name: 'SD2.5', billing_mode: 'tiered_expr', billing_expr: prices[1].billing_expr, billing_usage_schema: prices[1].billing_usage_schema }] }
assert.equal(priceVideoModels({ models: [models[1]], pricingRows: [seedVariantRow], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '480p ¥0.30/秒 · 720p ¥0.60/秒 · 1080p ¥1.20/秒')
assert.equal(estimateVideoPrice({ modelId: 'seedance-2.5', resolution: '720p', seconds: 4, pricingRows: [seedVariantRow], groupRatio: ratio, keyGroup: '视频专用' }).label, '约 ¥2.40')
// A variant with an unrecognised unit field must not be underquoted.
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [{ ...happyRow, billing_plugin_variants: [{ ...happyVariant, billing_usage_schema: { ...happySchema, input_seconds: { type: 'number', unit: 'frame' } } }] }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '价格未知')
// A multi-field tier without a generated-seconds component has no predictable floor.
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [{ ...happyRow, billing_plugin_variants: [{ ...happyVariant, billing_expr: 'tier("base", u("input_seconds") * 0.05)' }] }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '价格未知')
// The per-second figure is exact for this plugin (images only, never a reference video), so the
// catalogue label never carries a "from" qualifier; another metered add-on makes it unknown.
assert.equal(happyPrice.priceLabel.includes('起'), false)
assert.equal(priceVideoModels({ models: [{ id: 'happywan' }], pricingRows: [{ ...happyRow, billing_usage_schema: { ...happySchema, videos: { type: 'number', unit: 'count', description: { zh: '附加次数' } } }, billing_plugin_variants: [{ ...happyVariant, billing_usage_schema: { ...happySchema, videos: { type: 'number', unit: 'count', description: { zh: '附加次数' } } }, billing_expr: 'tier("base", u("seconds") * 0.05 + u("videos") * 0.1)' }] }], groupRatio: ratio, keyGroup: '视频专用' })[0].priceLabel, '价格未知', 'an extra metered field other than reference-video seconds cannot be quoted as exact')
// Cached labels from older builds ("价格未知" or the old "起" floor marker) are re-priced; current ones are kept.
assert.equal(videoPriceNeedsRefresh({ priceLabel: '价格未知' }), true)
assert.equal(videoPriceNeedsRefresh({ priceLabel: '480p ¥0.04/秒起 · 720p ¥0.05/秒起' }), true)
assert.equal(videoPriceNeedsRefresh({}), true)
assert.equal(videoPriceNeedsRefresh({ priceLabel: '480p ¥0.05/秒 · 720p ¥0.06/秒' }), false)
assert.equal(videoPriceNeedsRefresh({ priceLabel: '¥0.20/次' }), false)
console.log('video-models: 31 passed, 0 failed')
