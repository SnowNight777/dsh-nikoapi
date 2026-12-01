/** Image catalogue: intersect the Key's /v1/models with the site price table. */
const IMAGE_ENDPOINT_TYPES = new Set(['image-generation', 'image-edit', 'image-edits'])
const IMAGE_MODEL_HINTS = /(?:^|[^a-z0-9])(?:gpt-image|dall-e|flux|seedream|imagen|qwen-image|kolors|hunyuan-image|ideogram|recraft|nano-banana|sd(?:3|xl)|stable-diffusion)/i
const DECIMALS = 10000
const round4 = value => Math.round(value * DECIMALS) / DECIMALS
const FIXED_CALL = /fixed\(\s*([0-9]+(?:\.[0-9]+)?)\s*\)/i

/**
 * `billing_expr` may price a request as a flat amount, e.g. `tier("标准计费", fixed(0.1))`.
 * That amount is already in the site's display currency (CNY) and is multiplied by the
 * group ratio only — no currency conversion is applied anywhere.
 * Returns null when the expression still depends on usage (p / cr / cc / cc1h / c).
 */
export function fixedPerCall(expr) {
  const text = typeof expr === 'string' ? expr : ''
  const match = FIXED_CALL.exec(text)
  if (!match) return null
  const rest = text.replace(FIXED_CALL, ' ').replace(/"[^"]*"|'[^']*'/g, ' ').replace(/\btier\b/gi, ' ')
  if (/[A-Za-z_]/.test(rest)) return null
  const amount = Number(match[1])
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

/** A model is an image model when the site says so, or when its name clearly says so. */
export function isImageModel(id, endpointTypes = []) {
  const types = Array.isArray(endpointTypes) ? endpointTypes : []
  if (types.some(type => IMAGE_ENDPOINT_TYPES.has(type))) return true
  return IMAGE_MODEL_HINTS.test(String(id ?? ''))
}

/** The price table is keyed by model id; only rows that can really take `images` are usable. */
export function normalizeImagePricing(rows) {
  const out = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = typeof row?.model_name === 'string' ? row.model_name.trim() : ''
    if (!id || out.has(id)) continue
    const endpointTypes = Array.isArray(row.supported_endpoint_types) ? row.supported_endpoint_types.slice(0, 32) : []
    out.set(id, {
      id,
      endpointTypes,
      endpoint: endpointTypes.some(type => IMAGE_ENDPOINT_TYPES.has(type)),
      quotaType: Number(row.quota_type) || 0,
      modelPrice: Number(row.model_price) > 0 ? Number(row.model_price) : 0,
      modelRatio: Number(row.model_ratio) > 0 ? Number(row.model_ratio) : 0,
      billingMode: typeof row.billing_mode === 'string' ? row.billing_mode : '',
      billingExpr: typeof row.billing_expr === 'string' ? row.billing_expr : '',
      groups: Array.isArray(row.enable_groups) ? row.enable_groups.filter(group => typeof group === 'string').slice(0, 256) : [],
    })
  }
  return out
}

/**
 * One row per model the supplied Key can use.
 * Every model is listed: the site's flags and the name hints are only used to sort
 * image-capable models first, never to hide a model the Key can call.
 * `perCall` is only filled when the site charges a flat price per request; a
 * metered model (quota_type 0 / expression billing) is never reported as free.
 */
export function imageCatalogue({ models, modelIds, pricingRows, groupRatio, keyGroup }) {
  const pricing = normalizeImagePricing(pricingRows)
  const ratios = groupRatio && typeof groupRatio === 'object' ? groupRatio : {}
  const groups = keyGroup && keyGroup !== 'auto' ? [keyGroup] : Object.keys(ratios)
  const source = Array.isArray(models) ? models : Array.isArray(modelIds) ? modelIds : []
  const seen = new Set()
  const rows = []
  const priceOf = id => {
    const price = pricing.get(id)
    const ratio = groups.map(group => (typeof ratios[group] === 'number' ? ratios[group] : null)).find(value => value !== null) ?? null
    // A flat `model_price` and a flat `fixed(N)` expression are both quoted in the site's
    // display currency (CNY): only the group ratio is applied, never a currency conversion.
    const flat = price && price.quotaType === 1 && price.modelPrice > 0 ? price.modelPrice : null
    const fixed = price ? fixedPerCall(price.billingExpr) : null
    const unitPrice = flat ?? fixed
    const perCall = unitPrice !== null && ratio !== null ? round4(unitPrice * ratio) : null
    const billing = perCall !== null ? 'per-call'
      : (price && (price.billingExpr || price.billingMode === 'tiered_expr' || price.modelRatio > 0) ? 'metered' : 'unknown')
    return { perCall, billing, ratio, modelPrice: flat }
  }
  for (const raw of source) {
    const id = (typeof raw === 'string' ? raw : raw?.id)?.trim?.() ?? ''
    if (!id || seen.has(id)) continue
    const own = Array.isArray(raw?.endpointTypes) ? raw.endpointTypes : []
    const price = pricing.get(id)
    const types = own.length ? own : (price?.endpointTypes ?? [])
    const imageCapable = isImageModel(id, types) || price?.endpoint === true
    seen.add(id)
    rows.push({ id, imageCapable, currency: 'CNY', ...priceOf(id) })
  }
  // The site may expose image models the Key's own /v1/models does not mention.
  for (const price of pricing.values()) {
    if (!price.endpoint || seen.has(price.id) || !isImageModel(price.id, price.endpointTypes)) continue
    seen.add(price.id)
    rows.push({ id: price.id, imageCapable: true, currency: 'CNY', ...priceOf(price.id) })
  }
  return rows.sort((left, right) => (Number(right.imageCapable) - Number(left.imageCapable)) || left.id.localeCompare(right.id))
}

/** Keep the user's default model when it still exists, otherwise fall back to the first row. */
export function pickImageModel(rows, preferred) {
  const list = Array.isArray(rows) ? rows : []
  if (preferred && list.some(row => row.id === preferred)) return preferred
  return list[0]?.id ?? null
}

/** Price of one request, or null when the site bills the model by usage. */
export function quotedPerCall(rows, modelId) {
  const row = (Array.isArray(rows) ? rows : []).find(entry => entry.id === modelId)
  return row && row.billing === 'per-call' && typeof row.perCall === 'number' ? row.perCall : null
}

export function priceLabel(row) {
  if (!row) return null
  return row.billing === 'per-call' && typeof row.perCall === 'number' ? `¥${row.perCall}` : '按量'
}

/** Small TTL cache; the UI shows when the list was read so a stale row is never silent. */
export function createCatalogueCache(ttlMs = 15 * 60 * 1000) {
  const entries = new Map()
  return {
    read(key, now = Date.now()) {
      const hit = entries.get(key)
      return hit && now - hit.at < ttlMs ? hit : null
    },
    write(key, value, now = Date.now()) {
      entries.set(key, { ...value, at: now })
      return value
    },
    clear(key) {
      if (key === undefined) entries.clear()
      else entries.delete(key)
    },
  }
}
