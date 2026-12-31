import { isDeepStrictEqual } from 'node:util'

/** Plan cost-meter edits. Never write a partial replacement table or claim foreign configuration. */
export const BALANCE_LABEL = 'NikoAPI'
export const PRICE_PROVIDER = 'nikoapi'
export const BALANCE_VAR = 'NIKOAPI_MANAGEMENT_TOKEN'
const UNPRICED_NOTE = 'dsh-nikoapi: unavailable rate; '

/**
 * Portable account-balance template supplied by the user.
 * The final screenshot selects CNY as the source currency (no FX conversion).
 * extract.unit is retained verbatim; cost-meter's top-level unit takes precedence.
 * /api/user/self requires an account credential with profile:read, not a model Key.
 */
export function balanceEntry({ origin, refreshMinutes = 15, credentialVar = BALANCE_VAR }) {
  const site = new URL(origin)
  return {
    enabled: true, display: 'both', refreshMinutes,
    label: BALANCE_LABEL, labelEn: BALANCE_LABEL,
    unit: 'CNY', convertToDisplayCurrency: false,
    dashboardUrl: `${site.origin}/console`, allowedHosts: [site.host], allowInsecureHttp: false,
    request: { url: `${site.origin}/api/user/self`, method: 'GET', headers: { Authorization: `Bearer {{${credentialVar}}}` } },
    extract: { remaining: { op: 'divide', path: 'data.quota', by: 500_000 }, maxBudget: 200, spend: 'info.spend', unit: 'USD' },
  }
}

function credentialOf(entry) {
  const value = Object.entries(entry?.request?.headers ?? {}).find(([key]) => key.toLowerCase() === 'authorization')?.[1]
  return typeof value === 'string' ? /^Bearer\s+\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/i.exec(value)?.[1] : undefined
}

/** A user's working account query can be reused, but never rewritten or claimed as ours. */
export function isNikoAccountBalance(entry, origin) {
  if (!entry || typeof entry !== 'object') return false
  const extract = entry.extract ?? {}
  return entry.request?.url === `${new URL(origin).origin}/api/user/self`
    && (entry.request?.method ?? 'GET').toUpperCase() === 'GET' && !!credentialOf(entry)
    && entry.unit === 'CNY' && entry.convertToDisplayCurrency !== true
    && extract.remaining?.op === 'divide' && extract.remaining.path === 'data.quota' && extract.remaining.by === 500_000
    && extract.maxBudget === 200 && extract.spend === 'info.spend'
}

/** Recognize the *old generated shape* only in conjunction with the persisted ownership reference. */
function isLegacyShape(entry) {
  const extract = entry?.extract ?? {}
  return entry?.label === BALANCE_LABEL && (entry.request?.method ?? 'GET') === 'GET'
    && extract.remaining?.op === 'divide' && extract.remaining.path === 'data.total_available' && extract.remaining.by > 0
    && extract.maxBudget?.op === 'divide' && extract.maxBudget.path === 'data.total_granted' && extract.maxBudget.by === extract.remaining.by
    && extract.spend?.op === 'divide' && extract.spend.path === 'data.total_used' && extract.spend.by === extract.remaining.by
}
function ownedBalanceMatches(entry, ownership, origin) {
  if (!ownership?.url || !ownership?.credentialVar || entry?.request?.url !== ownership.url || credentialOf(entry) !== ownership.credentialVar) return false
  let site
  try { site = new URL(origin ?? ownership.url).origin } catch { return false }
  return isNikoAccountBalance(entry, site) || (ownership.url === `${site}/api/usage/token/` && isLegacyShape(entry))
}

export const priceKeyOf = (provider, model) => `${provider}:${model}`
function splitPriceKey(key) {
  const at = typeof key === 'string' ? key.indexOf(':') : -1
  return at > 0 ? [key.slice(0, at), key.slice(at + 1)] : []
}
function marker(entry) { return entry?.unpriced === true && entry.notes?.startsWith(UNPRICED_NOTE) === true }
function mutableProvider(config, changes, provider) {
  if (!Object.hasOwn(changes, provider)) {
    const previous = config.prices?.providers?.[provider] ?? {}
    changes[provider] = { ...previous, models: { ...(previous.models ?? {}) } }
  }
  return changes[provider].models
}
function removeMarker(config, changes, key) {
  const [provider, model] = splitPriceKey(key)
  if (!provider) return
  const current = (changes[provider]?.models ?? config.prices?.providers?.[provider]?.models ?? {})[model]
  if (marker(current)) delete mutableProvider(config, changes, provider)[model]
}
function exactPrice(price) {
  return price?.kind === 'perMillion' && price.reference !== true && ['USD', 'CNY'].includes(price.currency)
    && ['input', 'output', 'cacheHit'].every(key => Number.isFinite(price[key]) && price[key] >= 0)
}

export function planBinding(current, options) {
  const config = current ?? {}
  let balances = [...(config.customBalances ?? [])]
  const previousOwned = options.ownedBalance
  const oldMatches = balances.filter(entry => ownedBalanceMatches(entry, previousOwned, options.origin))
  // Migrate only the precisely owned wrong token-quota entry. Ambiguous/untracked entries stay untouched.
  if (oldMatches.length === 1 && isLegacyShape(oldMatches[0])) balances = balances.filter(entry => entry !== oldMatches[0])
  let index = balances.findIndex(entry => isNikoAccountBalance(entry, options.origin))
  const created = index < 0
  if (created && balances.length >= 8) return { ok: false, reason: 'cost-meter already holds 8 custom balance entries; no existing entry was changed' }
  let ownedBalance = null
  if (created) {
    index = balances.length
    balances.push(balanceEntry(options))
    ownedBalance = { url: balances[index].request.url, credentialVar: options.credentialVar ?? BALANCE_VAR }
  } else if (ownedBalanceMatches(balances[index], previousOwned, options.origin)) {
    ownedBalance = previousOwned
  }

  const overrides = { ...(config.priceOverrides ?? {}) }
  const custom = { ...(config.prices?.custom ?? {}) }
  const providerChanges = {}
  const owned = new Set(options.ownedPriceKeys ?? [])
  const ownedUnknown = new Set(options.ownedUnpricedKeys ?? [])
  const expected = new Set(options.models.map(model => priceKeyOf(model.provider || PRICE_PROVIDER, model.id)))
  for (const key of owned) if (!expected.has(key)) {
    if (overrides[key] === '__custom__') { delete overrides[key]; delete custom[key] }
  }
  for (const key of ownedUnknown) if (!expected.has(key)) removeMarker(config, providerChanges, key)

  const priced = [], unpriced = [], conflicts = [], ownedPriceKeys = [], ownedUnpricedKeys = []
  for (const model of options.models) {
    const provider = model.provider || PRICE_PROVIDER
    const key = priceKeyOf(provider, model.id)
    const oldTable = config.prices?.providers?.[provider]?.models ?? {}
    // An explicit user mapping wins. Do not replace it, even if it uses the same provider/model name.
    if ((Object.hasOwn(overrides, key) && !owned.has(key))
      || (Object.hasOwn(custom, key) && !owned.has(key))
      || (Object.hasOwn(oldTable, model.id) && !(ownedUnknown.has(key) && marker(oldTable[model.id])))) {
      conflicts.push({ key, reason: 'existing user price kept' })
      continue
    }
    if (exactPrice(model.price)) {
      removeMarker(config, providerChanges, key)
      overrides[key] = '__custom__'
      custom[key] = { currency: model.price.currency, cacheMiss: model.price.input, cacheHit: model.price.cacheHit, output: model.price.output,
        ...(Number.isFinite(model.price.cacheWrite) ? { cacheWrite: model.price.cacheWrite } : {}) }
      ownedPriceKeys.push(key)
      priced.push({ provider, id: model.id, key })
    } else {
      if (owned.has(key) && overrides[key] === '__custom__') { delete overrides[key]; delete custom[key] }
      // __custom__ requires three numeric buckets and CANNOT carry unpriced. Use the real provider-table contract.
      mutableProvider(config, providerChanges, provider)[model.id] = {
        unpriced: true, notes: UNPRICED_NOTE + (model.price?.note || 'the API does not provide an exact representable tariff'),
        sourceUrl: `${new URL(options.origin).origin}/api/pricing`,
      }
      ownedUnpricedKeys.push(key)
      unpriced.push({ provider, id: model.id, key, kind: model.price?.kind ?? 'unknown', note: model.price?.note ?? '' })
    }
  }
  return { ok: true,
    patch: { customBalances: balances, priceOverrides: overrides,
      prices: { custom, ...(Object.keys(providerChanges).length ? { providers: providerChanges } : {}) } },
    summary: { balanceIndex: index, balance: ownedBalance, balanceCreated: created, balanceReused: !created,
      legacyBalanceRetained: oldMatches.length > 1, priced, unpriced, conflicts, ownedPriceKeys, ownedUnpricedKeys },
  }
}

const ACCOUNT_PATH = '/api/user/self'
const TOKEN_QUOTA_PATH = '/api/usage/token/'

/** A user's own NikoAPI balance row, current or legacy shape, is already the answer. */
function isNikoLabelEntry(entry, site) {
  if (entry?.label !== BALANCE_LABEL) return false
  const url = entry?.request?.url
  return url === `${site}${ACCOUNT_PATH}` || url === `${site}${TOKEN_QUOTA_PATH}`
}

// v0.2.0 appended a new main-site query after switching away from an official
// relay. Only fold the exact, untouched generated pair, never arbitrary labels.
function repairAppendedBalance(rows, owned, site, options) {
  if (owned < 1 || owned !== rows.length - 1 || !site.startsWith('https://')) return null
  const credentialVar = options.credentialVar ?? BALANCE_VAR
  const template = origin => balanceEntry({ origin, credentialVar, refreshMinutes: options.refreshMinutes })
  if (!isDeepStrictEqual(rows[owned], template(site))) return null
  const related = rows.filter(row => credentialOf(row) === credentialVar)
  if (related.length !== 2) return null
  const prior = related[0]
  let previous
  try { previous = new URL(prior.request.url).origin } catch { return null }
  if (previous === site || !previous.startsWith('https://') || !options.officialOrigins?.includes(previous)
    || !isDeepStrictEqual(prior, template(previous))) return null
  // Keep the old slot; no other entry changes index, credentials or presentation.
  const next = rows.slice(0, owned)
  next[next.indexOf(prior)] = rows[owned]
  return { ok: true, changed: true, created: false, reused: true, deduplicated: true,
    patch: { customBalances: next }, balance: options.ownedBalance }
}

/**
 * Balance-only plan: reuse whatever already answers the question, otherwise add one entry.
 * Prices are never part of this patch, so it can run beside the price calculators.
 * Existing rows win — a template-shaped row, a row we created earlier, or any NikoAPI-labelled
 * row on this origin. Only a site-origin change relocates the row we created.
 */
export function planBalanceBinding(current, options = {}) {
  const config = current ?? {}
  let site = ''
  try { site = new URL(options.origin).origin } catch { site = '' }
  if (!site) return { ok: false, changed: false, created: false, reused: false, patch: null, balance: null, reason: 'a site origin is required before the account balance can be linked' }
  const credentialVar = options.credentialVar ?? BALANCE_VAR
  const rows = [...(config.customBalances ?? [])]
  // Verify ownership against the saved origin, not the new destination.
  const matches = rows.filter(entry => ownedBalanceMatches(entry, options.ownedBalance))
  const retain = { ok: true, changed: false, created: false, reused: true, retained: true, patch: null, balance: null }
  if (matches.length > 1) return retain
  const owned = matches.length ? rows.indexOf(matches[0]) : -1
  if (owned >= 0) {
    const url = rows[owned].request?.url
    if (url === `${site}${ACCOUNT_PATH}`) {
      const previousCredential = credentialOf(rows[owned])
      if (previousCredential === credentialVar) {
        const repair = repairAppendedBalance(rows, owned, site, options)
        if (repair) return repair
        return { ok: true, changed: false, created: false, reused: true,
          balance: { url, credentialVar: previousCredential ?? credentialVar } }
      }
      const next = [...rows]
      const entry = structuredClone(rows[owned])
      const headers = { ...(entry.request?.headers ?? {}) }
      const authHeader = Object.keys(headers).find(key => key.toLowerCase() === 'authorization') ?? 'Authorization'
      headers[authHeader] = `Bearer {{${credentialVar}}}`
      entry.request = { ...(entry.request ?? {}), headers }
      next[owned] = entry
      return { ok: true, changed: true, created: false, reused: true, patch: { customBalances: next },
        balance: { url, credentialVar } }
    }
    if (rows.some((entry,i) => i !== owned && (isNikoAccountBalance(entry, site) || isNikoLabelEntry(entry, site)))) return retain
    const next = [...rows]
    const prior = rows[owned]
    const target = balanceEntry({ origin: site, refreshMinutes: prior.refreshMinutes ?? options.refreshMinutes, credentialVar })
    if (isLegacyShape(prior)) next[owned] = target
    else {
      // Only change generated network fields. Never forward custom headers, bodies or login rules.
      const source = balanceEntry({ origin: url, credentialVar: options.ownedBalance.credentialVar })
      if (!isDeepStrictEqual(prior.request, source.request) || prior.relogin || prior.adapter
        || !isDeepStrictEqual(prior.allowedHosts, source.allowedHosts) || prior.dashboardUrl !== source.dashboardUrl) return retain
      next[owned] = { ...prior, request: target.request, dashboardUrl: target.dashboardUrl,
        allowedHosts: target.allowedHosts, allowInsecureHttp: false }
    }
    return { ok: true, changed: true, created: false, reused: false, relocated: true, patch: { customBalances: next },
      balance: { url: next[owned].request.url, credentialVar } }
  }
  if (rows.some(entry => isNikoAccountBalance(entry, site) || isNikoLabelEntry(entry, site)
    || (options.ownedBalance?.url && entry?.request?.url === options.ownedBalance.url && credentialOf(entry) === options.ownedBalance.credentialVar)
    || (credentialOf(entry) === credentialVar && options.officialOrigins?.some(alias => entry?.request?.url === `${alias}${ACCOUNT_PATH}`)))) return retain
  if (rows.length >= 8) {
    return { ok: false, changed: false, created: false, reused: false, patch: null, balance: null,
      reason: 'cost-meter already holds 8 custom balance entries; no existing entry was changed' }
  }
  const entry = balanceEntry({ origin: site, refreshMinutes: options.refreshMinutes, credentialVar })
  return { ok: true, changed: true, created: true, reused: false, patch: { customBalances: [...rows, entry] },
    balance: { url: entry.request.url, credentialVar } }
}

/** Remove precisely owned generated entries; an existing working account template is never owned. */
export function planUnbind(current, ownership = {}) {
  const config = current ?? {}
  const rows = [...(config.customBalances ?? [])]
  const matches = rows.filter(entry => ownedBalanceMatches(entry, ownership.balance))
  const balances = matches.length === 1 ? rows.filter(entry => entry !== matches[0]) : rows
  const overrides = { ...(config.priceOverrides ?? {}) }, custom = { ...(config.prices?.custom ?? {}) }, providerChanges = {}
  const removed = []
  for (const key of new Set(ownership.ownedPriceKeys ?? [])) {
    if (overrides[key] === '__custom__') { delete overrides[key]; delete custom[key]; removed.push(key) }
  }
  for (const key of new Set(ownership.ownedUnpricedKeys ?? [])) removeMarker(config, providerChanges, key)
  return { patch: { customBalances: balances, priceOverrides: overrides,
    prices: { custom, ...(Object.keys(providerChanges).length ? { providers: providerChanges } : {}) } },
    removed, legacyBalanceAmbiguous: false, balanceRetained: matches.length > 1 }
}
