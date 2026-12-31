/**
 * Whitelist normalizers for data the NikoAPI dashboard returns.
 *
 * Nothing here echoes an upstream object unchanged: credentials (PAT, model
 * Key, masked key), account identifiers, e-mail addresses and unrelated
 * upstream settings never leave the host. All JavaScript-facing timestamps are
 * epoch milliseconds; `null` always means "not available / no samples", never
 * a made-up zero.
 */
import { createHash } from 'node:crypto'
import { catalogTiers, displayTiers, noticeTiers } from './tiers.js'

const CHANNEL_STATUSES = new Set(['operational', 'degraded', 'failed', 'unknown'])

/** @param {unknown} value */
export function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** @param {unknown} value */
export function nonNeg(value) {
  const n = finite(value)
  return n !== null && n >= 0 ? n : null
}

/** @param {unknown} value */
export function positive(value) {
  const n = finite(value)
  return n !== null && n > 0 ? n : null
}

/** @param {unknown} value */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** `null` for missing, non-numeric or non-positive timestamps. */
export function secondsToMs(value) {
  const n = finite(value)
  return n !== null && n > 0 && Number.isSafeInteger(n * 1000) ? n * 1000 : null
}

function optionalText(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function textOf(value, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

// Names are user-editable and can themselves be pasted credentials or emails.
export function safeLabel(value) {
  if (typeof value !== 'string' || /\S+@\S+|(?:^|[^a-z0-9])(?:nap_|sk-|bearer\s+)\S+/i.test(value)) return ''
  return value.trim()
}

// Use the same finite domain as the notification comparator. Explicit zero is
// valid in a verified user's price notice, never a substitute for a missing price.
function ratioValue(value) {
  return nonNeg(value) !== null && value <= 1e12 ? value : null
}

function uniqueStrings(values) {
  const out = []
  for (const value of values) {
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (trimmed !== '' && !out.includes(trimmed)) out.push(trimmed)
  }
  return out
}

/** `auto_groups` / list fields that must always be arrays of non-empty strings. */
export function stringArray(value) {
  return Array.isArray(value) ? uniqueStrings(value) : []
}

/** `model_limits` is stored as a comma-joined string upstream. */
export function splitModelLimits(value) {
  if (Array.isArray(value)) return uniqueStrings(value.flatMap(item => (typeof item === 'string' ? item.split(',') : [])))
  if (typeof value !== 'string') return []
  return uniqueStrings(value.split(','))
}

/** `allow_ips` is stored newline-joined upstream; tolerate commas/spaces. */
export function splitAllowIps(value) {
  if (Array.isArray(value)) return uniqueStrings(value.flatMap(item => (typeof item === 'string' ? item.split(/[\s,]+/) : [])))
  if (typeof value !== 'string') return []
  return uniqueStrings(value.split(/[\s,]+/))
}

/** Stable, opaque account identity for local de-duplication; never the raw id. */
export function accountKeyFor(origin, accountId) {
  return createHash('sha256').update(`nikoapi-account:${origin}:${accountId}`).digest('hex').slice(0, 24)
}

/* ------------------------------------------------------------------ Keys */

/**
 * Masked, minimized key metadata. Upstream returns a masked `key` and the
 * owning `user_id`; both are dropped, the raw row is never forwarded.
 * @param {unknown} raw
 */
export function normalizeKey(raw) {
  if (!isRecord(raw)) return null
  const id = finite(raw.id)
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const status = finite(raw.status)
  const expires = finite(raw.expired_time)
  const created = finite(raw.created_time)
  const accessed = finite(raw.accessed_time)
  return {
    id,
    name: safeLabel(raw.name) || `#${id}`,
    group: safeLabel(raw.group),
    autoGroups: stringArray(raw.auto_groups),
    crossGroupRetry: raw.cross_group_retry === true,
    status: status === 1 ? 'enabled' : status === 2 ? 'disabled' : status === 3 ? 'expired' : status === 4 ? 'exhausted' : 'unknown',
    unlimitedQuota: raw.unlimited_quota === true,
    remainQuota: nonNeg(raw.remain_quota),
    usedQuota: nonNeg(raw.used_quota),
    todayQuota: nonNeg(raw.today_quota),
    modelLimitsEnabled: raw.model_limits_enabled === true,
    modelLimits: splitModelLimits(raw.model_limits),
    allowIps: splitAllowIps(raw.allow_ips),
    allowUserQuotaQuery: raw.allow_user_quota_query === true,
    expiresAt: expires !== null && expires > 0 ? expires * 1000 : null,
    createdAt: created !== null && created > 0 ? created * 1000 : null,
    accessedAt: accessed !== null && accessed > 0 ? accessed * 1000 : null,
  }
}

/**
 * One page of `GET /api/token/` (`{page, page_size, total, items}`).
 * Returns null when the envelope or any row is inconsistent so the caller can
 * report `incomplete` instead of presenting a partial directory as complete.
 */
export function keyListPageFromBody(body, page, size) {
  const data = body?.data
  if (!isRecord(data) || !Array.isArray(data.items)) return null
  const total = finite(data.total)
  if (!Number.isSafeInteger(total) || total < 0) return null
  if (data.page !== undefined && data.page !== page) return null
  if (data.page_size !== undefined && (!Number.isSafeInteger(data.page_size) || data.page_size <= 0 || data.page_size > 100)) return null
  const items = data.items.map(normalizeKey)
  if (items.some(item => item === null)) return null
  if (new Set(items.map(item => item.id)).size !== items.length) return null
  if (items.length > size || items.length > total) return null
  return { items, total }
}

/** `total` from `GET /api/token/?p=1&size=1`; null when the envelope is broken. */
export function keysTotalFromBody(body) {
  const data = body?.data
  if (!isRecord(data) || !Array.isArray(data.items)) return null
  const total = finite(data.total)
  if (!Number.isSafeInteger(total) || total < 0 || data.items.length > total) return null
  if (data.page !== undefined && data.page !== 1) return null
  return total
}

/** Fixed-group options for the Key editor (`usable_group` + `group_ratio`). */
export function groupOptionsFromPricing(body) {
  if (!isRecord(body) || !isRecord(body.usable_group)) return null
  const ratios = isRecord(body.group_ratio) ? body.group_ratio : {}
  return Object.keys(body.usable_group)
    .filter(name => name !== '' && name !== 'auto')
    .map(name => ({
      name,
      description: textOf(body.usable_group[name]),
      ratio: ratioValue(ratios[name]),
    }))
}

/** Auto groups the account may select, straight from `GET /api/pricing.auto_groups`. */
export function autoGroupsFromPricing(body) {
  if (!isRecord(body) || !Array.isArray(body.auto_groups)) return null
  return stringArray(body.auto_groups)
}

/**
 * `{available, maxCount}` from `/api/token/auto-groups` (preferred) with the
 * pricing `auto_groups` list as fallback. Null only when neither source exists.
 */
export function autoGroupOptionsFrom(autoBody, pricingBody) {
  const groupsRaw = autoBody?.data?.groups
  const fromEndpoint = Array.isArray(groupsRaw) ? stringArray(groupsRaw) : null
  const fromPricing = autoGroupsFromPricing(pricingBody)
  if (fromEndpoint === null && fromPricing === null) return null
  const maxRaw = finite(autoBody?.data?.max_count)
  return {
    available: fromEndpoint ?? fromPricing,
    maxCount: Number.isSafeInteger(maxRaw) && maxRaw > 0 ? maxRaw : null,
  }
}

/* ---------------------------------------------------------------- Status */

/**
 * Public site facts and display-currency settings from `GET /api/status`.
 * Mirrors `GetUsdToCurrencyRate`: USD→1, CNY→usd_exchange_rate, CUSTOM→custom
 * exchange rate, TOKENS→1. `price` is the recharge price ratio.
 */
export function siteFromStatus(body) {
  const data = isRecord(body?.data) ? body.data : {}
  const quotaPerUnit = positive(data.quota_per_unit)
  const rawType = optionalText(data.quota_display_type)
  const code = rawType === null ? 'USD' : rawType.toUpperCase()
  const usdExchangeRate = positive(data.usd_exchange_rate)
  const customRate = positive(data.custom_currency_exchange_rate)
  const usdToDisplayRate = code === 'CNY' ? usdExchangeRate : code === 'CUSTOM' ? customRate : code === 'USD' || code === 'TOKENS' ? 1 : null
  const symbol = code === 'CNY' ? '¥' : code === 'USD' ? '$' : code === 'CUSTOM' ? (optionalText(data.custom_currency_symbol) ?? '¤') : ''
  const price = positive(data.price)
  const apiInfo = data.api_info_enabled !== false && Array.isArray(data.api_info)
    ? data.api_info.map(item => {
        if (!isRecord(item)) return null
        const url = optionalText(item.url)
        if (url === null) return null
        try {
          const address = new URL(url)
          if (!['https:', 'http:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) return null
        } catch { return null }
        return {
          id: finite(item.id),
          name: optionalText(item.route) ?? optionalText(item.name) ?? optionalText(item.description) ?? url,
          url,
          description: textOf(item.description),
          color: optionalText(item.color) ?? '',
        }
      }).filter(Boolean)
    : []
  const announcements = data.announcements_enabled !== false && Array.isArray(data.announcements)
    ? data.announcements.map((item, index) => {
        if (!isRecord(item) || typeof item.content !== 'string') return null
        const id = finite(item.id)
        const at = typeof item.publishDate === 'string' ? Date.parse(item.publishDate) : NaN
        return {
          id: Number.isSafeInteger(id) ? id : index,
          type: optionalText(item.type) ?? 'info',
          content: item.content,
          at: Number.isFinite(at) ? at : null,
        }
      }).filter(Boolean)
    : []
  return {
    name: optionalText(data.system_name) ?? 'NikoAPI',
    version: optionalText(data.version) ?? '',
    quotaPerUnit,
    currency: { code, symbol, quotaPerUnit, usdExchangeRate, usdToDisplayRate, price },
    apiInfo,
    announcements,
    noticeText: optionalText(data.api_key_notice) ?? '',
  }
}

/** `GET /api/notice` returns `{data: "<markdown>"}` (older builds may wrap it). */
export function noticeFromBody(body) {
  const data = body?.data
  if (typeof data === 'string') return data.trim()
  if (isRecord(data) && typeof data.content === 'string') return data.content.trim()
  return ''
}

/* -------------------------------------------------------------- Channels */

function channelStatus(value) {
  return CHANNEL_STATUSES.has(value) ? value : 'unknown'
}

function percentOrNull(value) {
  const n = finite(value)
  return n !== null && n >= 0 && n <= 100 ? n : null
}

function countOrNull(value) {
  const n = finite(value)
  return n !== null && n >= 0 && Number.isInteger(n) ? n : null
}

function normalizeTimeline(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const point of raw) {
    if (!isRecord(point)) continue
    const start = finite(point.start_at)
    if (start === null || start < 0) continue
    out.push({
      startAt: start * 1000,
      status: channelStatus(point.status),
      rate: percentOrNull(point.success_rate),
      successCount: countOrNull(point.success_count),
      failureCount: countOrNull(point.failure_count),
    })
  }
  return out
}

/**
 * One channel card. `publicView` keeps only the fields the anonymous summary
 * carries; every other metric stays null/empty instead of a synthetic zero.
 */
export function normalizeChannel(raw, { publicView = false } = {}) {
  if (!isRecord(raw)) return null
  const id = finite(raw.id)
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const color = typeof raw.name_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.name_color) ? raw.name_color : null
  const base = {
    id,
    name: optionalText(raw.public_name) ?? `#${id}`,
    nameColor: color,
    category: null,
    status: channelStatus(raw.status),
    rate: percentOrNull(raw.success_rate),
    successCount: null,
    failureCount: null,
    requests: null,
    avgDurationMs: null,
    avgFirstTokenMs: null,
    firstTokenSamples: null,
    cacheEnabled: false,
    cacheHitRate: null,
    cacheRawRate: null,
    ratio: null,
    timeline: [],
  }
  if (publicView) return base
  const successCount = countOrNull(raw.success_count)
  const failureCount = countOrNull(raw.failure_count)
  return {
    ...base,
    category: optionalText(raw.group_category),
    successCount,
    failureCount,
    requests: successCount !== null && failureCount !== null ? successCount + failureCount : null,
    avgDurationMs: nonNeg(raw.average_duration_ms),
    // Server-adjusted display value, matching what the main console shows.
    avgFirstTokenMs: nonNeg(raw.display_first_token_ms),
    firstTokenSamples: countOrNull(raw.first_token_samples),
    cacheEnabled: raw.cache_enabled === true,
    cacheHitRate: percentOrNull(raw.cache_display_rate),
    cacheRawRate: percentOrNull(raw.cache_hit_rate),
    ratio: ratioValue(raw.group_ratio),
    timeline: normalizeTimeline(raw.timeline),
  }
}

function normalizeCounts(raw) {
  const keys = ['operational', 'degraded', 'failed', 'unknown']
  if (isRecord(raw) && keys.every(key => countOrNull(raw[key]) !== null)) {
    return { operational: raw.operational, degraded: raw.degraded, failed: raw.failed, unknown: raw.unknown }
  }
  return null
}

function countsFromItems(items) {
  const counts = { operational: 0, degraded: 0, failed: 0, unknown: 0 }
  for (const item of items) counts[item.status] += 1
  return counts
}

/** Authorized `GET /api/channel-monitor/status` list; null when malformed. */
export function channelsFromStatusBody(body) {
  const data = body?.data
  if (!isRecord(data) || !Array.isArray(data.items)) return null
  const items = data.items.map(item => normalizeChannel(item)).filter(Boolean)
  if (items.length !== data.items.length) return null
  return {
    authorized: true,
    fallback: null,
    updatedAt: secondsToMs(data.last_updated_at),
    windowStart: secondsToMs(data.window_start),
    bucketSeconds: positive(data.bucket_seconds),
    counts: normalizeCounts(data.counts) ?? countsFromItems(items),
    items,
  }
}

/** Anonymous `GET /api/channel-monitor/public-summary`; null when malformed. */
export function publicSummaryFromBody(body) {
  const data = body?.data
  if (!isRecord(data) || !Array.isArray(data.monitors)) return null
  const items = data.monitors.map(item => normalizeChannel(item, { publicView: true })).filter(Boolean)
  if (items.length !== data.monitors.length) return null
  return {
    authorized: false,
    fallback: null,
    updatedAt: secondsToMs(data.last_updated_at),
    windowStart: null,
    bucketSeconds: null,
    counts: normalizeCounts(data.counts) ?? countsFromItems(items),
    items,
  }
}

/** Authorized `GET /api/channel-monitor/status/:id`; null when malformed. */
export function channelDetailFromBody(body) {
  const data = body?.data
  if (!isRecord(data) || !isRecord(data.monitor)) return null
  const channel = normalizeChannel(data.monitor)
  if (channel === null) return null
  const models = []
  for (const raw of Array.isArray(data.models) ? data.models : []) {
    if (!isRecord(raw)) continue
    const model = optionalText(raw.model)
    if (model === null) continue
    const successCount = countOrNull(raw.success_count)
    const failureCount = countOrNull(raw.failure_count)
    models.push({
      model,
      status: channelStatus(raw.status),
      rate: percentOrNull(raw.success_rate),
      successCount,
      failureCount,
      requests: successCount !== null && failureCount !== null ? successCount + failureCount : null,
      avgDurationMs: nonNeg(raw.average_duration_ms),
      avgFirstTokenMs: nonNeg(raw.display_first_token_ms),
      firstTokenSamples: countOrNull(raw.first_token_samples),
    })
  }
  let bucketSeconds = null
  if (channel.timeline.length >= 2) {
    const diff = channel.timeline[1].startAt - channel.timeline[0].startAt
    if (diff > 0 && diff % 1000 === 0) bucketSeconds = diff / 1000
  }
  return {
    updatedAt: secondsToMs(data.last_updated_at),
    windowStart: channel.timeline.length > 0 ? channel.timeline[0].startAt : null,
    bucketSeconds,
    channel,
    models,
  }
}

/* ------------------------------------------------------ Pricing / Market */

/** No inherited or special dictionary entries; allow explicit personal zero. */
export function numericRatioMap(raw) {
  const out = {}
  if (!isRecord(raw)) return out
  for (const [key, value] of Object.entries(raw)) {
    if (UNSAFE_KEYS.has(key) || key.trim() === '' || key === 'auto') continue
    const n = ratioValue(value)
    if (n !== null) out[key] = n
  }
  return out
}

function roundSignificant(value) {
  if (!Number.isFinite(value)) return null
  if (value === 0) return 0
  const rounded = Number(value.toPrecision(9))
  return Number.isFinite(rounded) ? rounded : null
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function sanitizeLocalized(value) {
  if (typeof value === 'string') return value
  if (!isRecord(value)) return null
  const out = {}
  for (const [lang, text] of Object.entries(value)) {
    if (UNSAFE_KEYS.has(lang)) continue
    if (typeof text === 'string' && /^[a-zA-Z-]{2,10}$/.test(lang)) out[lang] = text
  }
  return Object.keys(out).length > 0 ? out : null
}

/** Task/usage pricing schema: only unit/type/enum/label metadata (no identity fields). */
function sanitizeUsageSchema(raw) {
  if (!isRecord(raw)) return null
  const out = {}
  for (const field of Object.keys(raw).sort()) {
    if (UNSAFE_KEYS.has(field)) continue
    const def = raw[field]
    if (!isRecord(def)) continue
    const entry = {}
    if (typeof def.type === 'string') entry.type = def.type
    if (typeof def.unit === 'string') entry.unit = def.unit
    if (Array.isArray(def.enum)) entry.enum = def.enum.filter(v => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
    if (isRecord(def.enumLabels)) {
      const labels = {}
      for (const [key, label] of Object.entries(def.enumLabels)) {
        if (UNSAFE_KEYS.has(key)) continue
        const clean = sanitizeLocalized(label)
        if (clean !== null) labels[key] = clean
      }
      entry.enumLabels = labels
    }
    const description = sanitizeLocalized(def.description)
    if (description !== null) entry.description = description
    const unitLabel = sanitizeLocalized(def.unitLabel)
    if (unitLabel !== null) entry.unitLabel = unitLabel
    out[field] = entry
  }
  return Object.keys(out).length > 0 ? out : null
}

function normalizeVariant(raw) {
  if (!isRecord(raw)) return null
  const pluginKey = optionalText(raw.plugin_key) ?? optionalText(raw.plugin_name) ?? ''
  const billingExpr = textOf(raw.billing_expr)
  const billingMode = textOf(raw.billing_mode)
  if (pluginKey === '' && billingExpr === '' && billingMode === '') return null
  return {
    pluginKey,
    pluginName: optionalText(raw.plugin_name) ?? pluginKey,
    billingMode,
    billingExpr,
    usageSchema: sanitizeUsageSchema(raw.billing_usage_schema),
  }
}

/** Pricing-relevant part of a usage schema (no human labels/descriptions). */
function pricingSchema(schema) {
  if (!isRecord(schema)) return null
  const out = {}
  for (const field of Object.keys(schema).sort()) {
    if (UNSAFE_KEYS.has(field)) continue
    const def = schema[field]
    if (!isRecord(def)) continue
    const entry = {}
    if (typeof def.type === 'string') entry.type = def.type
    if (typeof def.unit === 'string') entry.unit = def.unit
    if (Array.isArray(def.enum)) entry.enum = [...def.enum].sort()
    out[field] = entry
  }
  return Object.keys(out).length > 0 ? out : null
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (isRecord(value)) {
    const out = {}
    for (const key of Object.keys(value).sort()) {
      if (UNSAFE_KEYS.has(key)) continue
      const next = value[key]
      if (next !== undefined) out[key] = canonicalize(next)
    }
    return out
  }
  return value
}

function usageSchemaHasFields(schema) {
  return isRecord(schema) && Object.keys(schema).length > 0
}

/** Mirrors web `withBasePricing`: ordinary requests pay the model-level price. */
function baseView(row) {
  return row.ordinaryPricing ? { ...row, variants: [], usageSchema: null } : row
}

function isDynamicPricing(row) {
  const base = baseView(row)
  if (base.variants.length > 0) return base.variants.some(v => v.billingMode !== 'ratio' && v.billingExpr.trim() !== '')
  return base.billingMode === 'tiered_expr' && base.billingExpr.trim() !== ''
}

function isTaskUsagePricing(row) {
  return usageSchemaHasFields(baseView(row).usageSchema)
}

/** Mirrors web `isUnconfiguredTaskUsageModel`: a task schema without a usable price rule. */
function isUnconfiguredTaskPricing(row) {
  const base = baseView(row)
  if (base.variants.length > 0) {
    return base.variants.every(variant => {
      if (variant.billingMode === 'ratio') return !(finite(base.modelRatio) > 0) && !(finite(base.modelPrice) > 0)
      return variant.billingExpr.trim() === ''
    })
  }
  return base.quotaType !== 1 && usageSchemaHasFields(base.usageSchema) && !isDynamicPricing(row)
}

/**
 * Pricing-rule fingerprint: SHA-256 over every non-identity field that can
 * change what a request costs. Display-only fields (plugin_name, icon,
 * descriptions, examples) are excluded, so a label edit never looks like a
 * price change; a changed expression, schema, ratio or variant list does.
 */
function variantRules(row) {
  return row.variants
    .map(variant => ({ pluginKey: variant.pluginKey, billingMode: variant.billingMode, billingExpr: variant.billingExpr, usageSchema: pricingSchema(variant.usageSchema) }))
    .sort((a, b) => a.pluginKey < b.pluginKey ? -1 : a.pluginKey > b.pluginKey ? 1 : 0)
}

function fingerprintOf(rules) {
  return createHash('sha256').update(JSON.stringify(canonicalize(rules))).digest('hex').slice(0, 32)
}

function pricingFingerprint(row) {
  return fingerprintOf({
    model: row.name,
    quotaType: row.quotaType,
    modelRatio: row.modelRatio,
    modelPrice: row.modelPrice,
    completionRatio: row.completionRatio,
    cacheRatio: row.cacheRatio,
    createCacheRatio: row.createCacheRatio,
    imageRatio: row.imageRatio,
    audioRatio: row.audioRatio,
    audioCompletionRatio: row.audioCompletionRatio,
    groups: [...row.groups].sort(),
    billingMode: row.billingMode,
    billingExpr: row.billingExpr,
    imagePriceExpr: row.imagePriceExpr,
    ordinaryPricing: row.ordinaryPricing,
    usageSchema: pricingSchema(row.usageSchema),
    variants: variantRules(row),
  })
}

function expressionBilled(row) {
  if (row.billingMode === 'tiered_expr' || row.billingExpr.trim() !== '') return true
  if (row.ordinaryPricing) return false
  return row.variants.some(variant => variant.billingExpr.trim() !== '' || (variant.billingMode !== '' && variant.billingMode !== 'ratio'))
}

/**
 * Display prices for one model under one group ratio, in the site's display
 * currency (standard, not recharge-adjusted):
 *   per 1M tokens (USD) = model_ratio * 2 * group_ratio      [price.ts calculateTokenPrice]
 *   quota_per_unit converts wallet balances only, not the model square's price.
 *   then multiplied by usdToDisplayRate (the console's formatBillingCurrencyFromUSD).
 * Output = input * completion_ratio; cache hit / cache write / image / audio
 * are null unless their ratio is configured (upstream returns NaN → we never
 * invent a price). Dynamic prices retain their kind and never use the static
 * placeholders. Only complete supported expressions include display tiers.
 */
export function priceForGroup(row, ratio, currency) {
  if (row.billing?.unconfigured === true) return { kind: 'unconfigured' }
  const r = ratioValue(ratio)
  const toDisplay = positive(currency?.usdToDisplayRate)
  if (r === null || !toDisplay || (row.quotaType !== 0 && row.quotaType !== 1)) return { kind: 'unknown' }
  if (expressionBilled(row)) {
    const tiers = displayTiers(row.tiers, r * toDisplay)
    return tiers ? { kind: 'expression', tiers } : { kind: 'expression' }
  }
  if (row.quotaType === 1) {
    const perCall = finite(row.modelPrice)
    if (perCall === null || perCall <= 0) return { kind: 'unknown' }
    const value = roundSignificant(perCall * r * toDisplay)
    return value === null || (value === 0 && r > 0) ? { kind: 'unknown' } : { kind: 'perCall', perCall: value }
  }
  const modelRatio = finite(row.modelRatio)
  const completion = finite(row.completionRatio)
  if (modelRatio === null || modelRatio <= 0 || completion === null) return { kind: 'unknown' }
  const input = 2 * modelRatio * r * toDisplay
  if (!Number.isFinite(input) || (input === 0 && r > 0)) return { kind: 'unknown' }
  const cacheRatio = finite(row.cacheRatio)
  const createCacheRatio = finite(row.createCacheRatio)
  const imageRatio = finite(row.imageRatio)
  const audioRatio = finite(row.audioRatio)
  const audioCompletionRatio = finite(row.audioCompletionRatio)
  return {
    kind: 'perMillion',
    input: roundSignificant(input),
    output: roundSignificant(input * completion),
    cacheHit: cacheRatio === null ? null : roundSignificant(input * cacheRatio),
    cacheWrite: createCacheRatio === null ? null : roundSignificant(input * createCacheRatio),
    image: imageRatio === null ? null : roundSignificant(input * imageRatio),
    audioInput: audioRatio === null ? null : roundSignificant(input * audioRatio),
    audioOutput: audioRatio === null || audioCompletionRatio === null ? null : roundSignificant(input * audioRatio * audioCompletionRatio),
  }
}

/**
 * Whitelisted `/api/pricing` row with billing classification, sanitized
 * plugin variants and the pricing-rule fingerprint.
 */
export function normalizePricingRow(raw) {
  if (!isRecord(raw)) return null
  const name = optionalText(raw.model_name)
  if (name === null) return null
  const tags = typeof raw.tags === 'string'
    ? uniqueStrings(raw.tags.split(','))
    : Array.isArray(raw.tags) ? uniqueStrings(raw.tags) : []
  const variants = []
  if (Array.isArray(raw.billing_plugin_variants)) {
    for (const item of raw.billing_plugin_variants) {
      const variant = normalizeVariant(item)
      if (variant !== null) variants.push(variant)
    }
  }
  const row = {
    name,
    description: textOf(raw.description),
    icon: textOf(raw.icon),
    tags,
    vendorId: finite(raw.vendor_id),
    ownerBy: textOf(raw.owner_by),
    quotaType: raw.quota_type === 1 || raw.quota_type === 0 ? raw.quota_type : null,
    billingMode: textOf(raw.billing_mode),
    billingExpr: textOf(raw.billing_expr),
    imagePriceExpr: textOf(raw.image_price_expr),
    modelRatio: ratioValue(raw.model_ratio),
    modelPrice: ratioValue(raw.model_price),
    completionRatio: ratioValue(raw.completion_ratio),
    cacheRatio: ratioValue(raw.cache_ratio),
    createCacheRatio: ratioValue(raw.create_cache_ratio),
    imageRatio: ratioValue(raw.image_ratio),
    audioRatio: ratioValue(raw.audio_ratio),
    audioCompletionRatio: ratioValue(raw.audio_completion_ratio),
    groups: stringArray(raw.enable_groups).filter(group => !UNSAFE_KEYS.has(group) && group !== 'auto'),
    endpoints: stringArray(raw.supported_endpoint_types),
    ordinaryPricing: raw.ordinary_pricing === true,
    usageSchema: sanitizeUsageSchema(raw.billing_usage_schema),
    variants,
  }
  const dynamic = isDynamicPricing(row)
  row.tiers = catalogTiers(row)
  const taskUsage = isTaskUsagePricing(row)
  const unconfigured = isUnconfiguredTaskPricing(row)
  const category = taskUsage ? 'task' : dynamic ? 'dynamic' : row.quotaType === 0 ? 'token' : 'request'
  const fingerprint = pricingFingerprint(row)
  row.billing = { category, dynamic, taskUsage, unconfigured, ordinaryPricing: row.ordinaryPricing, fingerprint }
  row.rulesFingerprint = fingerprint
  return row
}

function performanceMetrics(raw) {
  return {
    avgLatencyMs: nonNeg(raw.avg_latency_ms),
    successRate: percentOrNull(raw.success_rate),
    avgTps: nonNeg(raw.avg_tps),
  }
}

/**
 * Per-model 24h performance from `GET /api/perf-metrics/summary`.
 * Failure degrades the section; it never fails the market response.
 */
export function performanceFromSummary(body, failureCode) {
  const data = body?.data
  if (!isRecord(data) || !Array.isArray(data.models)) {
    return { available: false, windowStart: null, windowEnd: null, summary: null, models: {}, ...(failureCode ? { code: failureCode } : {}) }
  }
  const summary = isRecord(data.summary) ? performanceMetrics(data.summary) : null
  const models = Object.create(null)
  const series = values => Array.isArray(values) ? values.map(point => {
    const at = secondsToMs(point?.ts)
    return at === null ? null : { at, successRate: percentOrNull(point.success_rate) }
  }).filter(Boolean) : []
  for (const raw of data.models) {
    if (!isRecord(raw)) continue
    const name = optionalText(raw.model_name)
    if (name === null) continue
    models[name] = {
      ...performanceMetrics(raw),
      series: series(raw.recent_success_series),
    }
  }
  const recent = isRecord(data.recent_success_series) ? data.recent_success_series : {}
  for (const [name, points] of Object.entries(recent)) {
    if (Object.hasOwn(models, name) && Array.isArray(points)) models[name].series = series(points)
  }
  return { available: true, windowStart: secondsToMs(data.window_start), windowEnd: secondsToMs(data.window_end), summary, models }
}

/**
 * Per-model 24h performance detail (`GET /api/perf-metrics?model=...&hours=24`):
 * server buckets with TTFT/latency/success/TPS, the model summary, and the
 * per-group breakdown. Null when the payload is not a QueryResult.
 */
export function performanceDetailFrom(body) {
  const data = body?.data
  if (!isRecord(data)) return null
  const point = raw => {
    if (!isRecord(raw)) return null
    const at = secondsToMs(raw.ts)
    if (at === null) return null
    return {
      at,
      avgTtftMs: nonNeg(raw.avg_ttft_ms),
      ...performanceMetrics(raw),
    }
  }
  const summary = isRecord(data.summary) ? performanceMetrics(data.summary) : null
  const series = Array.isArray(data.series) ? data.series.map(point).filter(Boolean) : []
  const groups = []
  for (const raw of Array.isArray(data.groups) ? data.groups : []) {
    if (!isRecord(raw)) continue
    const group = optionalText(raw.group)
    if (group === null) continue
    groups.push({
      group,
      avgTtftMs: nonNeg(raw.avg_ttft_ms),
      ...performanceMetrics(raw),
      series: Array.isArray(raw.series) ? raw.series.map(point).filter(Boolean) : [],
    })
  }
  return {
    model: optionalText(data.model_name) ?? '',
    seriesSchema: textOf(data.series_schema),
    summary,
    windowStart: secondsToMs(data.window_start),
    windowEnd: secondsToMs(data.window_end),
    series,
    groups,
  }
}

/**
 * Assemble the public model market from `/api/status`, `/api/pricing` and
 * `/api/perf-metrics/summary` results.
 */
export function buildMarket({ pricingBody, site, perfBody, perfFailureCode, fetchedAt }) {
  const rows = Array.isArray(pricingBody?.data) ? pricingBody.data : []
  const currency = site.currency
  const usable = isRecord(pricingBody?.usable_group) ? pricingBody.usable_group : {}
  const groupRatio = numericRatioMap(pricingBody?.group_ratio)
  const groupNames = Object.keys(usable).filter(name => name !== '' && name !== 'auto' && !UNSAFE_KEYS.has(name))
  const vendorById = new Map()
  const vendors = []
  for (const raw of Array.isArray(pricingBody?.vendors) ? pricingBody.vendors : []) {
    if (!isRecord(raw)) continue
    const id = finite(raw.id)
    const name = optionalText(raw.name)
    if (id === null || name === null || vendorById.has(id)) continue
    const vendor = { id, name, icon: textOf(raw.icon) }
    vendorById.set(id, vendor)
    vendors.push(vendor)
  }
  const endpoints = {}
  if (isRecord(pricingBody?.supported_endpoint)) {
    for (const [type, value] of Object.entries(pricingBody.supported_endpoint)) {
      if (UNSAFE_KEYS.has(type) || !isRecord(value) || typeof value.path !== 'string' || !/^\/(?!\/)/.test(value.path)) continue
      endpoints[type] = { path: value.path, method: textOf(value.method) }
    }
  }
  const orderRaw = isRecord(pricingBody?.model_order) ? pricingBody.model_order : {}
  const order = {
    recommended: stringArray(orderRaw.recommended),
    requests: stringArray(orderRaw.requests),
    tokens: stringArray(orderRaw.tokens),
  }
  const performance = performanceFromSummary(perfBody, perfFailureCode)
  const groupModelCount = new Map(groupNames.map(name => [name, 0]))
  const models = []
  for (const raw of rows) {
    const row = normalizePricingRow(raw)
    if (row === null) continue
    const priceGroups = row.groups.includes('all') ? groupNames : row.groups
    const pricesByGroup = {}
    for (const group of priceGroups) {
      pricesByGroup[group] = priceForGroup(row, groupModelCount.has(group) ? groupRatio[group] : null, currency)
      if (groupModelCount.has(group)) groupModelCount.set(group, groupModelCount.get(group) + 1)
    }
    models.push({
      name: row.name,
      description: row.description,
      icon: row.icon,
      tags: row.tags,
      vendor: row.vendorId !== null ? (vendorById.get(row.vendorId) ?? null) : null,
      quotaType: row.quotaType,
      billingMode: row.billingMode,
      billingExpr: row.billingExpr,
      imagePriceExpr: row.imagePriceExpr,
      modelRatio: row.modelRatio,
      modelPrice: row.modelPrice,
      completionRatio: row.completionRatio,
      cacheRatio: row.cacheRatio,
      createCacheRatio: row.createCacheRatio,
      imageRatio: row.imageRatio,
      audioRatio: row.audioRatio,
      audioCompletionRatio: row.audioCompletionRatio,
      groups: row.groups,
      endpoints: row.endpoints,
      usageSchema: row.usageSchema,
      variants: row.variants,
      billing: row.billing,
      rulesFingerprint: row.rulesFingerprint,
      basePrice: priceForGroup(row, 1, currency),
      pricesByGroup,
      performance: Object.hasOwn(performance.models, row.name) ? performance.models[row.name] : null,
    })
  }
  const groups = groupNames.map(name => ({
    name,
    description: textOf(usable[name]),
    ratio: ratioValue(groupRatio[name]),
    models: groupModelCount.get(name) ?? 0,
  }))
  return {
    fetchedAt,
    version: textOf(pricingBody?.pricing_version),
    currency,
    groups,
    vendors,
    endpoints,
    order,
    autoGroups: stringArray(pricingBody?.auto_groups),
    models,
    performance: {
      available: performance.available,
      hours: 24,
      windowStart: performance.windowStart,
      windowEnd: performance.windowEnd,
      summary: performance.summary,
      ...(performance.code ? { code: performance.code } : {}),
    },
  }
}

/**
 * One row of `GET /api/pricing?view=changes` (metadata already stripped by the
 * server). Keeps every field that can change a personal price or rule, plus
 * rule-only plugin variants and a pricing-rule fingerprint for diffing.
 */
export function normalizeChangeRow(raw) {
  const row = normalizePricingRow(raw)
  if (row === null) return null
  const usageSchema = pricingSchema(row.usageSchema)
  const variants = variantRules(row)
  // Price alerts distinguish ordinary rate changes from a change of rules.
  // Do not include ordinary model prices, group membership or display labels.
  const variantFingerprint = fingerprintOf({ ordinaryPricing: row.ordinaryPricing, usageSchema, variants })
  const expressionRates = row.tiers ? noticeTiers(row.tiers) : null
  return {
    model: row.name,
    quotaType: row.quotaType,
    modelRatio: row.modelRatio,
    modelPrice: row.modelPrice,
    completionRatio: row.completionRatio,
    cacheRatio: row.cacheRatio,
    createCacheRatio: row.createCacheRatio,
    imageRatio: row.imageRatio,
    audioRatio: row.audioRatio,
    audioCompletionRatio: row.audioCompletionRatio,
    groups: row.groups,
    billingMode: row.billingMode,
    billingExpr: row.billingExpr,
    imagePriceExpr: row.imagePriceExpr,
    ordinaryPricing: row.ordinaryPricing,
    usageSchema,
    variants,
    variantFingerprint,
    ...(expressionRates && {
      expressionRates,
      expressionRule: fingerprintOf(row.tiers.map(tier => [tier.condition, Object.keys(tier.rates)])),
    }),
    billing: row.billing,
    rulesFingerprint: row.rulesFingerprint,
    pricingVersion: textOf(raw.pricing_version),
  }
}
