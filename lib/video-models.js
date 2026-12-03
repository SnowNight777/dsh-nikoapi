const NUMBER = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?'
const UNIT_LEAF = new RegExp(`^tier\\(\\s*"([^"\\n]{1,64})"\\s*,\\s*u\\(\\s*"([A-Za-z_][A-Za-z0-9_]*)"\\s*\\)\\s*\\*\\s*(${NUMBER})\\s*\\)$`, 'i')
const FIXED_TIER = new RegExp(`^\\s*tier\\(\\s*"([^"\\n]{1,64})"\\s*,\\s*fixed\\(\\s*(${NUMBER})\\s*\\)\\s*\\)\\s*$`, 'i')
const round2 = value => Math.round(value * 100) / 100
const money = value => `¥${round2(value).toFixed(2)}`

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

/** Parse only complete, narrowly supported price expressions. Any wrapper/operator we do not understand is unpriced. */
function parseVideoBilling(expression) {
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
    const fixed = FIXED_TIER.exec(text)
    if (fixed) {
      const amount = Number(fixed[2])
      return Number.isFinite(amount) && amount >= 0 ? { fixed: true, tier: fixed[1], amount } : null
    }
    const unit = UNIT_LEAF.exec(text)
    if (!unit) return null
    const amount = Number(unit[3])
    return Number.isFinite(amount) && amount >= 0 ? { fixed: false, tiers: [{ tier: unit[1], field: unit[2], amount }] } : null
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

/** Prices are matched by model ID and rendered in the unit explicitly declared by the site's pricing schema. */
export function priceVideoModels({ models, pricingRows, groupRatio, keyGroup, autoGroups } = {}) {
  const byId = new Map()
  for (const row of Array.isArray(pricingRows) ? pricingRows : []) {
    if (typeof row?.model_name === 'string' && row.model_name.trim() && !byId.has(row.model_name.trim())) byId.set(row.model_name.trim(), row)
  }
  return (Array.isArray(models) ? models : []).map(model => {
    const rate = byId.get(model?.id)
    const groups = rate && priceGroups(rate, groupRatio, keyGroup, autoGroups)
    const unknown = { ...model, priceLabel: '价格未知', priceDetail: '' }
    const parsed = rate && typeof rate.billing_expr === 'string' ? parseVideoBilling(rate.billing_expr) : null
    if (!rate || !groups || !parsed) return unknown
    if (parsed.fixed) {
      const label = `${priceText([parsed.amount * groups.min, parsed.amount * groups.max])}/次`
      return { ...model, priceLabel: label, priceDetail: `${parsed.tier}：价格表为固定单次价格` }
    }
    const schema = rate.billing_usage_schema && typeof rate.billing_usage_schema === 'object' ? rate.billing_usage_schema : {}
    const fields = [...new Set(parsed.tiers.map(row => row.field))]
    if (!parsed.tiers.length || fields.length !== 1) return unknown
    const unit = unitLabel(fields[0], schema)
    if (!unit) return unknown
    const resolutionSchema = schema.resolution && typeof schema.resolution === 'object' && Array.isArray(schema.resolution.enum) ? schema.resolution : null
    const validTiers = resolutionSchema ? parsed.tiers.filter(row => resolutionSchema.enum.some(value => String(value).toLowerCase() === row.tier.toLowerCase())) : parsed.tiers
    if (!validTiers.length) return unknown
    const summaries = validTiers.map(row => {
      const amount = priceText([row.amount * groups.min, row.amount * groups.max])
      const isResolution = resolutionSchema?.enum.some(value => String(value).toLowerCase() === row.tier.toLowerCase()) === true
      const tierLabel = row.tier.toLowerCase() === '4k' ? '4K' : row.tier
      const prefix = validTiers.length === 1 && !isResolution ? '' : `${tierLabel} `
      const label = `${prefix}${amount}/${unit.label}`
      const detail = `${prefix.trim() ? `${prefix.trim()}：` : ''}${amount}/${unit.label}（价格表单位）`
      return { label, detail }
    })
    return { ...model, priceLabel: summaries.map(row => row.label).join(' · '), priceDetail: summaries.map(row => row.detail).join('；') }
  })
}

/** Estimate one request from the active site table; returns unknown unless the complete expression and unit are explicit. */
export function estimateVideoPrice({ modelId, resolution, seconds, pricingRows, groupRatio, keyGroup, autoGroups } = {}) {
  const row = (Array.isArray(pricingRows) ? pricingRows : []).find(item => item?.model_name === modelId)
  if (!row || typeof row.billing_expr !== 'string') return { known: false, label: '费用未知', detail: '站点价格表未提供可识别的计费规则。' }
  const groups = priceGroups(row, groupRatio, keyGroup, autoGroups)
  if (!groups) return { known: false, label: '费用未知', detail: '当前 Key 分组倍率无法确定。' }
  const parsed = parseVideoBilling(row.billing_expr)
  if (!parsed) return { known: false, label: '费用未知', detail: '站点计费表达式含无法安全估算的条件或单位。' }
  if (parsed.fixed) {
    const amount = priceText([parsed.amount * groups.min, parsed.amount * groups.max])
    return { known: true, label: `${amount}/次`, detail: `价格表单位：每次；按当前分组倍率估算 ${amount}/次。` }
  }
  const fields = [...new Set(parsed.tiers.map(item => item.field))]
  if (fields.length !== 1 || !parsed.tiers.length) return { known: false, label: '费用未知', detail: '站点计费表达式含不一致字段或未声明单位。' }
  const schema = row.billing_usage_schema && typeof row.billing_usage_schema === 'object' ? row.billing_usage_schema : {}
  const unit = unitLabel(fields[0], schema)
  if (!unit) return { known: false, label: '费用未知', detail: '站点价格表单位未声明或暂不支持。' }
  const quantity = unit.factor === 'seconds' ? Number(seconds) : unit.factor === 'minutes' ? Number(seconds) / 60 : 1
  if (!Number.isFinite(quantity) || quantity <= 0) return { known: false, label: '费用未知', detail: '无法根据当前请求参数确定计费数量。' }
  let candidates = parsed.tiers
  const resolutionSchema = schema.resolution && typeof schema.resolution === 'object' && Array.isArray(schema.resolution.enum) ? schema.resolution : null
  if (resolutionSchema) {
    if (!resolutionSchema.enum.some(value => String(value).toLowerCase() === String(resolution).toLowerCase())) return { known: false, label: '费用未知', detail: '当前分辨率不在价格表枚举内。' }
    candidates = candidates.filter(item => item.tier.toLowerCase() === String(resolution).toLowerCase())
  } else if (candidates.length > 1) return { known: false, label: '费用未知', detail: '价格表存在多个档位但未声明档位参数。' }
  if (candidates.length !== 1) return { known: false, label: '费用未知', detail: '无法唯一匹配价格表档位。' }
  const rate = candidates[0].amount
  const perUnit = priceText([rate * groups.min, rate * groups.max])
  const total = priceText([rate * quantity * groups.min, rate * quantity * groups.max])
  return total ? { known: true, label: `约 ${total}`, detail: `价格表单位：${perUnit}/${unit.label} × ${quantity} ${unit.label}（${resolution}），预计总费用 ${total}。` }
    : { known: false, label: '费用未知', detail: '价格计算结果无效。' }
}

export function priceFingerprint({ modelId, pricingRows, groupRatio, keyGroup, autoGroups }) {
  const row = (Array.isArray(pricingRows) ? pricingRows : []).find(item => item?.model_name === modelId) ?? null
  const ratios = priceGroups(row, groupRatio, keyGroup, autoGroups)
  return JSON.stringify({ keyGroup, autoGroups: keyGroup === 'auto' ? autoGroups : [], row, ratios })
}
