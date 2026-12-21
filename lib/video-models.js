const NUMBER = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?'
const UNIT_TERM = new RegExp(`^u\\(\\s*"([A-Za-z_][A-Za-z0-9_]*)"\\s*\\)\\s*\\*\\s*(${NUMBER})$`, 'i')
const SCALED_UNIT_TERM = new RegExp(`^(${NUMBER})\\s*\\*\\s*u\\(\\s*"([A-Za-z_][A-Za-z0-9_]*)"\\s*\\)$`, 'i')
const TIER = /^tier\(\s*"([^"\n]{1,64})"\s*,\s*([\s\S]+)\)$/i
const FIXED = new RegExp(`^fixed\\(\\s*(${NUMBER})\\s*\\)$`, 'i')
const round2 = value => Math.round(value * 100) / 100
const money = value => `¥${round2(value).toFixed(2)}`
export const UNKNOWN_VIDEO_PRICE = '价格未知'

function stripOuterParens(value) {
  let text = value.trim()
  while (text.startsWith('(') && text.endsWith(')')) {
    let depth = 0, quoted = false, escaped = false, closesAtEnd = false
    for (let index = 0; index < text.length; index++) {
      const char = text[index]
      if (quoted) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') quoted = false
        continue
      }
      if (char === '"') quoted = true
      else if (char === '(') depth++
      else if (char === ')') {
        depth--
        if (depth < 0) return text
        if (depth === 0) { closesAtEnd = index === text.length - 1; break }
      }
    }
    if (!closesAtEnd || depth !== 0) break
    text = text.slice(1, -1).trim()
  }
  return text
}

function topLevelConditional(text) {
  let depth = 0, quoted = false, escaped = false, question = -1
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '"') quoted = true
    else if (char === '(') depth++
    else if (char === ')') { if (--depth < 0) return null }
    else if (depth === 0 && char === '?' && question < 0) question = index
    else if (depth === 0 && char === ':' && question >= 0) return { question, colon: index }
  }
  return null
}

/** Split `a + b + c` at top level only; anything unbalanced or nested inside a wrapper is rejected. */
function splitTopLevelSum(text) {
  const terms = []
  let start = 0, depth = 0, quoted = false, escaped = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '"') quoted = true
    else if (char === '(') depth++
    else if (char === ')') { if (--depth < 0) return null }
    else if (char === '+' && depth === 0) { terms.push(text.slice(start, index)); start = index + 1 }
  }
  if (quoted || depth !== 0) return null
  terms.push(text.slice(start))
  return terms.map(term => term.trim())
}

/**
 * `tier("label", fixed(N))` or `tier("label", u("seconds") * N + u("input_seconds") * M)`.
 * A tier may add several usage fields; each term must be a plain unit price times a constant.
 */
function parseTier(text) {
  const match = TIER.exec(text)
  if (!match) return null
  const tier = match[1], body = match[2].trim()
  const fixed = FIXED.exec(body)
  if (fixed) {
    const amount = Number(fixed[1])
    return Number.isFinite(amount) && amount >= 0 ? { fixed: true, tier, amount } : null
  }
  const terms = splitTopLevelSum(body)
  if (!terms || terms.length === 0) return null
  const amounts = new Map()
  for (const term of terms) {
    if (!term) return null
    const unitMatch = UNIT_TERM.exec(term)
    const scaledMatch = unitMatch ? null : SCALED_UNIT_TERM.exec(term)
    let field, amount
    if (unitMatch) { field = unitMatch[1]; amount = Number(unitMatch[2]) }
    else if (scaledMatch) { field = scaledMatch[2]; amount = Number(scaledMatch[1]) }
    else return null
    if (!Number.isFinite(amount) || amount < 0) return null
    amounts.set(field, (amounts.get(field) ?? 0) + amount)
  }
  if (!amounts.size) return null
  return { fixed: false, tier, components: [...amounts.entries()].map(([field, amount]) => ({ field, amount })) }
}

/** Parse only complete, narrowly supported price expressions. Any wrapper/operator we do not understand is unpriced. */
function parseVideoBilling(expression) {
  if (typeof expression !== 'string') return null
  function parse(source, depth = 0) {
    if (depth > 16) return null
    const text = stripOuterParens(source)
    const conditional = topLevelConditional(text)
    if (conditional) {
      const condition = stripOuterParens(text.slice(0, conditional.question))
      const match = /^u\(\s*"resolution"\s*\)\s*==\s*"([^"\n]{1,64})"$/i.exec(condition)
      if (!match) return null
      const yes = parse(text.slice(conditional.question + 1, conditional.colon), depth + 1)
      const no = parse(text.slice(conditional.colon + 1), depth + 1)
      if (!yes || !no || yes.fixed || no.fixed || yes.tiers.length !== 1) return null
      if (yes.tiers[0].tier.toLowerCase() !== match[1].toLowerCase()) return null
      return { tiers: [...yes.tiers, ...no.tiers], fixed: false }
    }
    const tier = parseTier(text)
    if (!tier) return null
    if (!tier.fixed && !tier.components.some(component => component.amount > 0)) return null
    return tier.fixed ? { fixed: true, tier: tier.tier, amount: tier.amount } : { fixed: false, tiers: [tier] }
  }
  return parse(expression)
}

function priceGroups(row, groupRatio, keyGroup, autoGroups) {
  const enabled = Array.isArray(row?.enable_groups) ? row.enable_groups.filter(value => typeof value === 'string') : []
  let candidates = keyGroup === 'auto' ? (Array.isArray(autoGroups) ? autoGroups : []) : keyGroup ? [keyGroup] : []
  candidates = [...new Set(candidates.filter(value => value !== 'auto' && (enabled.length === 0 || enabled.includes('all') || enabled.includes(value))))]
  if (candidates.length === 0) return null
  const values = candidates.map(value => groupRatio?.[value])
  if (values.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) return null
  return { min: Math.min(...values), max: Math.max(...values) }
}

function priceText(amounts) {
  const values = amounts.filter(Number.isFinite).map(round2)
  if (!values.length) return null
  const min = Math.min(...values), max = Math.max(...values)
  return min === max ? money(min) : `¥${min.toFixed(2)}–${max.toFixed(2)}`
}

function unitLabel(field, schema) {
  const usage = schema?.[field]
  if (!usage || typeof usage !== 'object') return null
  const unit = typeof usage.unit === 'string' ? usage.unit.toLowerCase() : ''
  const zh = typeof usage.unitLabel?.zh === 'string' ? usage.unitLabel.zh : ''
  if (['second', 'seconds', 'sec', 's'].includes(unit) || zh.includes('秒')) return { label: '秒', factor: 'seconds' }
  if (['minute', 'minutes', 'min', 'm'].includes(unit) || zh.includes('分钟')) return { label: '分钟', factor: 'minutes' }
  if (['count', 'video', 'videos', 'request', 'requests'].includes(unit) || zh.includes('次') || zh.includes('条')) return { label: '次', factor: 'count' }
  return null
}

function fieldTitle(field, schema) {
  const usage = schema?.[field]
  const zh = typeof usage?.description?.zh === 'string' ? usage.description.zh.trim() : ''
  if (zh) return zh
  const en = typeof usage?.description?.en === 'string' ? usage.description.en.trim() : ''
  return en || field
}

function usageSchema(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function planSignature(parsed, schema) {
  if (parsed.fixed) return JSON.stringify({ fixed: true, amount: parsed.amount })
  return JSON.stringify(parsed.tiers.map(row => ({
    tier: row.tier.toLowerCase(),
    components: row.components.map(component => {
      const unit = unitLabel(component.field, schema)
      return { field: component.field, amount: component.amount, unit: unit ? `${unit.label}:${unit.factor}` : null }
    }).sort((left, right) => left.field.localeCompare(right.field)),
  })))
}

/**
 * A row that publishes `billing_plugin_variants` carries the effective tariffs in those variants; its
 * model-level `billing_expr` is then only the default rule (NikoAPI ships a zero placeholder for
 * happywan). Quote from the variants only, and only when every variant is understood and yields the
 * same plan: the request does not tell the client which server-side billing plugin will charge it.
 */
function effectiveVideoRate(row) {
  const variants = Array.isArray(row?.billing_plugin_variants) ? row.billing_plugin_variants : []
  if (variants.length === 0) {
    if (typeof row?.billing_expr !== 'string' || !row.billing_expr.trim()) return null
    const parsed = parseVideoBilling(row.billing_expr)
    return parsed ? { parsed, schema: usageSchema(row.billing_usage_schema) } : null
  }
  let resolved = null, signature = null
  for (const variant of variants) {
    if (!variant || typeof variant !== 'object' || Array.isArray(variant)) return null
    if (typeof variant.billing_mode === 'string' && variant.billing_mode !== '' && variant.billing_mode !== 'tiered_expr') return null
    if (typeof variant.billing_expr !== 'string' || !variant.billing_expr.trim()) return null
    const parsed = parseVideoBilling(variant.billing_expr)
    if (!parsed) return null
    const ownSchema = usageSchema(variant.billing_usage_schema)
    const schema = Object.keys(ownSchema).length ? ownSchema : usageSchema(row.billing_usage_schema)
    const currentSignature = planSignature(parsed, schema)
    if (resolved === null) { resolved = { parsed, schema }; signature = currentSignature }
    else if (currentSignature !== signature) return null
  }
  return resolved
}

/** Prices are matched by model ID and rendered in the unit explicitly declared by the site's pricing schema. */
export function priceVideoModels({ models, pricingRows, groupRatio, keyGroup, autoGroups } = {}) {
  const byId = new Map()
  for (const row of Array.isArray(pricingRows) ? pricingRows : []) {
    if (typeof row?.model_name === 'string' && row.model_name.trim() && !byId.has(row.model_name.trim())) byId.set(row.model_name.trim(), row)
  }
  return (Array.isArray(models) ? models : []).map(model => {
    const rate = byId.get(model?.id)
    const groups = rate && priceGroups(rate, groupRatio, keyGroup, autoGroups)
    const rule = groups ? effectiveVideoRate(rate) : null
    const unknown = { ...model, priceLabel: UNKNOWN_VIDEO_PRICE, priceDetail: '' }
    if (!rule) return unknown
    const { parsed, schema } = rule
    if (parsed.fixed) {
      const label = `${priceText([parsed.amount * groups.min, parsed.amount * groups.max])}/次`
      return { ...model, priceLabel: label, priceDetail: `${parsed.tier}：价格表为固定单次价格` }
    }
    if (!parsed.tiers.length) return unknown
    const described = []
    let fieldsSignature = null
    for (const row of parsed.tiers) {
      const components = []
      for (const component of row.components) {
        const unit = unitLabel(component.field, schema)
        if (!unit) return unknown
        components.push({ field: component.field, amount: component.amount, unit, title: fieldTitle(component.field, schema) })
      }
      if (!components.length) return unknown
      const signature = components.map(component => component.field).sort().join(',')
      if (fieldsSignature === null) fieldsSignature = signature
      else if (signature !== fieldsSignature) return unknown
      described.push({ tier: row.tier, components })
    }
    const resolutionSchema = schema.resolution && typeof schema.resolution === 'object' && Array.isArray(schema.resolution.enum) ? schema.resolution : null
    const validTiers = resolutionSchema ? described.filter(row => resolutionSchema.enum.some(value => String(value).toLowerCase() === row.tier.toLowerCase())) : described
    if (!validTiers.length) return unknown
    const summaries = []
    for (const row of validTiers) {
      const isResolution = resolutionSchema?.enum.some(value => String(value).toLowerCase() === row.tier.toLowerCase()) === true
      const tierLabel = row.tier.toLowerCase() === '4k' ? '4K' : row.tier
      const prefix = validTiers.length === 1 && !isResolution ? '' : `${tierLabel} `
      const detailPrefix = prefix.trim() ? `${prefix.trim()}：` : ''
      if (row.components.length === 1) {
        const component = row.components[0]
        const amount = priceText([component.amount * groups.min, component.amount * groups.max])
        if (!amount) return unknown
        summaries.push({ label: `${prefix}${amount}/${component.unit.label}`, detail: `${detailPrefix}${amount}/${component.unit.label}（价格表单位）` })
        continue
      }
      // Several usage fields add up in one tier (generated seconds + reference-video seconds, ...).
      // The picker label shows the generated-seconds component; its detail also lists any reference
      // input rate. Any other extra component could add an unknown amount: leave the model unpriced.
      const primary = row.components.find(component => component.field === 'seconds')
      if (!primary) return unknown
      const extra = row.components.filter(component => component !== primary && component.amount > 0)
      if (extra.some(component => component.field !== 'input_seconds')) return unknown
      const primaryAmount = priceText([primary.amount * groups.min, primary.amount * groups.max])
      if (!primaryAmount) return unknown
      const ordered = [primary, ...row.components.filter(component => component !== primary)]
      const detail = ordered.map(component => `${component.title} ${priceText([component.amount * groups.min, component.amount * groups.max])}/${component.unit.label}`).join(' + ')
      summaries.push({ label: `${prefix}${primaryAmount}/${primary.unit.label}`, detail: `${detailPrefix}${detail}（价格表单位）` })
    }
    return { ...model, priceLabel: summaries.map(row => row.label).join(' · '), priceDetail: summaries.map(row => row.detail).join('；') }
  })
}

/** Cached labels that are unknown or were written by an older build (with a "起" floor marker) must be re-priced. */
export function videoPriceNeedsRefresh(row) {
  return typeof row?.priceLabel !== 'string' || row.priceLabel === '' || row.priceLabel === UNKNOWN_VIDEO_PRICE || row.priceLabel.includes('起')
}

function fieldQuantity(field, unit, seconds, referenceVideoSeconds) {
  // NikoAPI's `input_seconds` rate is the sum of reference-video durations. A URL whose duration
  // is unknown must stay unpriced; never silently quote only the generated-video component.
  if (field === 'input_seconds') {
    if (referenceVideoSeconds === null || referenceVideoSeconds === undefined) return null
    const value = Number(referenceVideoSeconds)
    if (!Number.isFinite(value) || value < 0) return null
    return unit.factor === 'minutes' ? value / 60 : value
  }
  if (field === 'seconds' || field === 'duration') {
    const value = Number(seconds)
    if (!Number.isFinite(value) || value <= 0) return null
    return unit.factor === 'minutes' ? value / 60 : value
  }
  if (unit.factor === 'seconds' || unit.factor === 'minutes') return null
  if (unit.factor === 'count') return 1
  return null
}

/** Estimate one request from the active site table; returns unknown unless the complete expression and unit are explicit. */
export function estimateVideoPrice({ modelId, resolution, seconds, referenceVideoSeconds = 0, pricingRows, groupRatio, keyGroup, autoGroups } = {}) {
  const row = (Array.isArray(pricingRows) ? pricingRows : []).find(item => item?.model_name === modelId)
  if (!row) return { known: false, label: '费用未知', detail: '站点价格表未提供可识别的计费规则。' }
  const groups = priceGroups(row, groupRatio, keyGroup, autoGroups)
  if (!groups) return { known: false, label: '费用未知', detail: '当前 Key 分组倍率无法确定。' }
  const rule = effectiveVideoRate(row)
  if (!rule) return { known: false, label: '费用未知', detail: '站点计费表达式含无法安全估算的条件或单位。' }
  const { parsed, schema } = rule
  if (parsed.fixed) {
    const amount = priceText([parsed.amount * groups.min, parsed.amount * groups.max])
    return { known: true, label: `${amount}/次`, detail: `价格表单位：每次；按当前分组倍率估算 ${amount}/次。` }
  }
  if (!parsed.tiers.length) return { known: false, label: '费用未知', detail: '站点计费表达式含无法安全估算的条件或单位。' }
  let fieldsSignature = null
  const tiers = []
  for (const tierRow of parsed.tiers) {
    const components = []
    for (const component of tierRow.components) {
      const unit = unitLabel(component.field, schema)
      if (!unit) return { known: false, label: '费用未知', detail: '站点价格表单位未声明或暂不支持。' }
      components.push({ field: component.field, amount: component.amount, unit, title: fieldTitle(component.field, schema) })
    }
    const signature = components.map(component => component.field).sort().join(',')
    if (fieldsSignature === null) fieldsSignature = signature
    else if (signature !== fieldsSignature) return { known: false, label: '费用未知', detail: '站点计费表达式含不一致字段或未声明单位。' }
    tiers.push({ tier: tierRow.tier, components })
  }
  const resolutionSchema = schema.resolution && typeof schema.resolution === 'object' && Array.isArray(schema.resolution.enum) ? schema.resolution : null
  let candidates = tiers
  if (resolutionSchema) {
    if (!resolutionSchema.enum.some(value => String(value).toLowerCase() === String(resolution).toLowerCase())) return { known: false, label: '费用未知', detail: '当前分辨率不在价格表枚举内。' }
    candidates = candidates.filter(item => item.tier.toLowerCase() === String(resolution).toLowerCase())
  } else if (candidates.length > 1) return { known: false, label: '费用未知', detail: '价格表存在多个档位但未声明档位参数。' }
  if (candidates.length !== 1) return { known: false, label: '费用未知', detail: '无法唯一匹配价格表档位。' }
  const tier = candidates[0]
  const priced = []
  for (const component of tier.components) {
    const quantity = fieldQuantity(component.field, component.unit, seconds, referenceVideoSeconds)
    if (quantity === null) {
      if (component.amount === 0) { priced.push({ ...component, quantity: 0 }); continue }
      return { known: false, label: '费用未知', detail: '无法根据当前请求参数确定计费数量。' }
    }
    priced.push({ ...component, quantity })
  }
  const primary = priced.find(component => component.field === 'seconds')
  const ordered = primary && priced.length > 1 ? [primary, ...priced.filter(component => component !== primary)] : priced
  const totalCost = priced.reduce((sum, component) => sum + component.amount * component.quantity, 0)
  const total = priceText([totalCost * groups.min, totalCost * groups.max])
  if (!total) return { known: false, label: '费用未知', detail: '价格计算结果无效。' }
  if (priced.length === 1) {
    const component = priced[0]
    const perUnit = priceText([component.amount * groups.min, component.amount * groups.max])
    return { known: true, label: `约 ${total}`, detail: `价格表单位：${perUnit}/${component.unit.label} × ${component.quantity} ${component.unit.label}（${resolution}），预计总费用 ${total}。` }
  }
  const parts = ordered.map(component => `${component.title} ${priceText([component.amount * groups.min, component.amount * groups.max])}/${component.unit.label} × ${component.quantity} ${component.unit.label}`).join(' + ')
  return { known: true, label: `约 ${total}`, detail: `价格表单位：${parts}（${resolution}），预计总费用 ${total}。` }
}

export function priceFingerprint({ modelId, pricingRows, groupRatio, keyGroup, autoGroups }) {
  const row = (Array.isArray(pricingRows) ? pricingRows : []).find(item => item?.model_name === modelId) ?? null
  const ratios = priceGroups(row, groupRatio, keyGroup, autoGroups)
  return JSON.stringify({ keyGroup, autoGroups: keyGroup === 'auto' ? autoGroups : [], row, ratios })
}
