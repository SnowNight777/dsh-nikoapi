import { readFileSync as readNikoHistoryOptions } from 'node:fs'
/** NikoAPI Host: credentials stay server-side; exact model routes own runtime quotes. */
import { createNikoClient, NikoPermissionError } from './lib/niko.js'
import { address, advertised, planLines, measureLine } from './lib/lines.js'
import { createPortal } from './lib/portal.js'
import { createKeyDrafts } from './lib/key-drafts.js'
import { createInbox } from './lib/inbox.js'
import { createHistoryReader, publicProxyFetch } from './lib/public-history.js'
import { statePath } from './lib/state.js'
import { normalizePricing, hasExpressionBilling } from './lib/pricing.js'
import { normalizeGroups } from './lib/groups.js'
import { calculatePrice, hasManualPrice, usablePrice } from './lib/price-calculator.js'
import { API_KEY_ENV, findProvidersNamespace, isLlmModel, keyRef, keyRoute, groupProtocolMap, modelCapabilities, modelProtocols, normalizeProtocols, planRoutes, registrationStatus, routeEntries } from './lib/models.js'
import { readState, writeState, emptyState, keyMetadata, directoryKeyMetadata, keyPriceIdentity } from './lib/state.js'
import { planBalanceBinding } from './lib/costmeter.js'
import { createCatalogueCache, imageCatalogue, pickImageModel, quotedPerCall } from './lib/image-models.js'
import { createImageClient, decodeImage, downloadImage, normalizeSize, saveImages } from './lib/image-client.js'
import { createImageToolDefinition, imageToolFailureDiagnostic, installImageTool } from './lib/image-tool.js'
import { createVideoToolDefinitions, installVideoTools } from './lib/video-tool.js'
import { defineTool } from './lib/tool-definition.js'
import { HttpError } from './lib/http.js'
import { readFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createVideoClient, normalizeSiteOrigin, normalizeVideoRequest, saveVideo } from './lib/video-client.js'
import { priceVideoModels, estimateVideoPrice, priceFingerprint, videoPriceNeedsRefresh } from './lib/video-models.js'
import { videoCapabilities } from './lib/video-capabilities.js'
import { loadImageReferences } from './lib/video-references.js'
import { loadVideoReferences } from './lib/video-reference-videos.js'
import { HAPPY_WAN_MODEL, prepareHappyWanRequest, happyWanCapabilities, decorateHappyWanEstimate } from './lib/video-happywan.js'

export const name = 'nikoapi'
export const inject = ['credentials']
const PAT_REF = 'NIKOAPI_MANAGEMENT_TOKEN'
const patRefFor = _site => PAT_REF
const imageKeyRef = keyId => `NIKOAPI_IMAGE_KEY_${Number(keyId)}`
const videoKeyRef = keyId => `NIKOAPI_VIDEO_KEY_${Number(keyId)}`
const legacyPatRefFor = site => `${PAT_REF}_${createHash('sha256').update(site).digest('hex').slice(0, 16)}`
const legacyImageKeyRef = (keyId, site) => `NIKOAPI_IMAGE_KEY_${Number(keyId)}_${createHash('sha256').update(site).digest('hex').slice(0, 16)}`
const legacyVideoKeyRef = (keyId, site) => `NIKOAPI_VIDEO_KEY_${Number(keyId)}_${createHash('sha256').update(site).digest('hex').slice(0, 16)}`
const DEFAULT_BASE_URL = 'https://nikoapi.xyz'
const MAX_BODY_BYTES = 256 * 1024
const UNKNOWN_TASK_MAX_AGE_MS = 24 * 60 * 60 * 1000
const UNKNOWN_TASK_POLL_MS = 60 * 1000
const MAX_VIDEO_BODY_BYTES = 8 * 1024 * 1024
const KEY_REQUEST_SPACING_MS = 800
const KEY_RATE_LIMIT_FALLBACK_MS = 30_000
const KEY_READ_MAX_ATTEMPTS = 3
// Shared by the directory pages and Key reads of one confirmation. Never shorten Retry-After.
const keyRecoveryBudget = () => ({ waitLeftMs: 65_000 })
const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra })
const pair = (keyId, modelId) => JSON.stringify([keyId, modelId])
const safeFailure = error => {
  if (error instanceof NikoPermissionError) return fail('scope_missing', error.message, { scope: error.scope })
  if (error instanceof HttpError) {
    if (error.status === 429) return fail('rate_limited', 'NikoAPI rate-limited the request (HTTP 429). Try again later.')
    return fail(error.code === 'UNAUTHORIZED' ? 'credential_invalid' : 'upstream', error.message)
  }
  if (typeof error?.code === 'string' && /^[a-z_]+$/.test(error.code)) return error
  return fail('operation_failed', 'operation failed; existing credentials and unrelated settings were not exposed')
}
const SAFE_FAILURE_CODES = new Set([
  'bad_input', 'credential_invalid', 'disposed', 'key_missing', 'llm_unavailable', 'models_none',
  'model_preview_failed', 'no_credentials', 'operation_failed', 'pat_missing', 'registration_unverified',
  'route_conflict', 'scope_missing', 'state_unavailable', 'unknown_method', 'upstream', 'image_key_missing',
  'invalid_expression', 'unsupported_expression', 'unsupported_context', 'invalid_result', 'invalid_usage', 'video_key_missing', 'submission_unknown', 'video_failed',
  'bad_dir', 'network', 'rate_limited', 'timeout', 'too_large',
])
const SAFE_NATIVE_CODES = new Set([
  'EACCES', 'EBUSY', 'ECONNABORTED', 'ECONNREFUSED', 'ECONNRESET', 'EEXIST', 'EHOSTUNREACH',
  'EINTR', 'EINVAL', 'EIO', 'EISDIR', 'EMFILE', 'ENETUNREACH', 'ENFILE', 'ENOENT', 'ENOTDIR',
  'ENOMEM', 'EPIPE', 'ETIMEDOUT', 'ENOTFOUND', 'ERR_INVALID_ARG_TYPE', 'ERR_INVALID_URL',
  'BAD_URL', 'BAD_SCHEME', 'CROSS_ORIGIN', 'NO_FETCH', 'REDIRECT', 'BAD_JSON', 'TIMEOUT',
  'NETWORK', 'TOO_LARGE', 'UNAUTHORIZED', 'UPSTREAM', 'INCOMPLETE',
])
const SAFE_ERROR_NAMES = new Set([
  'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError',
  'AggregateError', 'AbortError', 'TimeoutError', 'HttpError', 'NikoPermissionError',
])
export function failureDiagnosticFields(method, error, code) {
  const operation = typeof method === 'string' && /^[a-z][A-Za-z0-9]{0,39}$/.test(method) ? method : 'unknown'
  const failureCode = SAFE_FAILURE_CODES.has(code) ? code : 'operation_failed'
  const errorName = SAFE_ERROR_NAMES.has(error?.name) ? error.name : 'Error'
  const causeCode = SAFE_FAILURE_CODES.has(error?.code) || SAFE_NATIVE_CODES.has(error?.code) ? error.code : 'none'
  return { operation, failureCode, errorName, causeCode, errorCode: causeCode === 'none' ? failureCode : causeCode }
}
export function formatFailureDiagnostic(method, error, code) {
  const fields = failureDiagnosticFields(method, error, code)
  return `nikoapi: ${fields.failureCode} method=${fields.operation} error=${fields.errorName} cause=${fields.causeCode}`
}

export function apply(ctx, config = {}, { now: keyNow = () => performance.now(), wait: keyWait = (ms, signal) => delay(ms, undefined, { signal }) } = {}) {
  const origin = normalizeSiteOrigin(config.baseUrl || DEFAULT_BASE_URL)
  const target = type => state.lines[type] || origin
  let state = emptyState()
  let preview = null
  let disposed = false
  let loadError
  let meter = null
  let meterEpoch = 0
  let meterConfig = null
  let billionContextEpoch = -1
  let queue = Promise.resolve()
  let syncScheduled = false
  let syncRequested = false
  let startupRefresh = false
  let ownRouteRevision = null
  const slots = new Map()
  const videoQuotes = new Map()
  const ready = readState().then(async value => {
    state = value
    if (state.baseUrl && state.baseUrl !== origin && !state.lines.custom.some(row => row.url === state.baseUrl)) {
      state.lines.custom.push({ name: '旧版地址（待确认）', url: state.baseUrl, custom: true })
    }
    state.baseUrl = null
    const store = credentials()
    const currentPat = await store?.resolve(PAT_REF).catch(() => null)
    if (!currentPat?.value) {
      const legacyPat = await store?.resolve(legacyPatRefFor(origin)).catch(() => null)
      if (legacyPat?.value) await store.set(PAT_REF, legacyPat.value)
    }
    // Registrations are process-local. A saved status is never proof of a live callback.
    state.costBinding = { ...state.costBinding, enabled: true, registeredCount: 0, lastStatus: 'waiting', lastMessage: '' }
  }).catch(error => { loadError = error })
  const save = () => disposed ? Promise.resolve() : writeState(state)
  const bump = () => { preview = null }
  const credentials = () => ctx.get('credentials')
  const settings = () => ctx.get('settings')
  const niko = () => createNikoClient({ baseUrl: origin })

  /**
   * The price table is a large account-wide document that changes rarely, yet every Key
   * preview, catalogue refresh and quote used to fetch its own copy. One short-lived entry
   * per site and credential identity removes that duplication; a non-forced refresh failure
   * can serve the last known table (flagged stale), while forced refreshes fail closed.
   */
  const PRICING_TTL_MS = 5 * 60_000
  const pricingCache = new Map()
  async function pricingFor({ force = false } = {}, identity = 'pat') {
    const site = origin
    const cacheKey = `${site}|${identity}`
    const hit = pricingCache.get(cacheKey)
    if (!force && hit && Date.now() - hit.at < PRICING_TTL_MS) return hit
    try {
      const credential = identity === 'anonymous' ? undefined : await requirePat()
      const table = await createNikoClient({ baseUrl: site }).pricing(credential, { requireIdentity: identity === 'identity' })
      const entry = { ...table, at: Date.now(), stale: false }
      pricingCache.set(cacheKey, entry)
      // Both requests use the same management token. A verified response serves either caller.
      if (credential !== undefined && table.authenticated) {
        const other = identity === 'identity' ? 'pat' : 'identity'
        pricingCache.set(`${site}|${other}`, entry)
      }
      while (pricingCache.size > 8) pricingCache.delete(pricingCache.keys().next().value)
      return entry
    } catch (error) {
      if (hit && !force) return { ...hit, stale: true }
      throw error
    }
  }
  /** Site or management-token changes make the cached table describe the wrong account. */
  const clearPricingCache = () => pricingCache.clear()
  const KEY_DIRECTORY_TTL_MS = 60_000
  const keyDirectoryCache = new Map()
  const retainedDisabledCredentials = new Set()
  const keyRequestWindows = new Map()
  const keyRequestAbort = new AbortController()
  // Only for read-only directory pages, secret reveals and setup model lists. Other POSTs never enter this queue.
  function keySetupRequest(work, { site = origin, recovery, keyId, action = 'listing Keys' } = {}) {
    let window = keyRequestWindows.get(site)
    if (!window) {
      for (const [oldSite, item] of keyRequestWindows) {
        if (!item.pending && Math.max(item.blockedUntil, item.finishedAt + KEY_REQUEST_SPACING_MS) <= keyNow()) keyRequestWindows.delete(oldSite)
      }
      window = { finishedAt: -Infinity, blockedUntil: -Infinity, pending: 0, tail: Promise.resolve() }
      keyRequestWindows.set(site, window)
    }
    function rateLimitFailure() {
      const seconds = Math.max(1, Math.ceil((window.blockedUntil - keyNow()) / 1000))
      return fail('rate_limited', `NikoAPI rate-limited ${action} (HTTP 429). Try again in ${seconds} seconds.`, { retryAfterSeconds: seconds, keyId })
    }
    async function readWithRecovery() {
      let retryAt = -Infinity, transportFailure
      for (let attempt = 1; ; attempt++) {
        const now = keyNow()
        const retryWait = Math.max(0, Math.max(window.blockedUntil, retryAt) - now)
        if (retryWait > 0) {
          if (!recovery || retryWait > recovery.waitLeftMs) {
            throw window.blockedUntil > now ? rateLimitFailure() : transportFailure
          }
          recovery.waitLeftMs -= retryWait
        }
        const earliest = Math.max(window.blockedUntil, retryAt, recovery ? window.finishedAt + KEY_REQUEST_SPACING_MS : -Infinity)
        try {
          while (!disposed && earliest > keyNow()) await keyWait(Math.ceil(earliest - keyNow()), keyRequestAbort.signal)
        } catch (error) {
          if (!disposed) throw error
        }
        if (disposed) throw fail('disposed', 'plugin is no longer active')
        try {
          const result = await work()
          if (disposed) throw fail('disposed', 'plugin is no longer active')
          return result
        } catch (error) {
          if (disposed) throw fail('disposed', 'plugin is no longer active')
          if (!(error instanceof HttpError)) throw error
          if (error.status === 429) {
            const cooldown = Math.max(KEY_REQUEST_SPACING_MS, error.retryAfterMs ?? KEY_RATE_LIMIT_FALLBACK_MS)
            window.blockedUntil = Math.max(window.blockedUntil, keyNow() + cooldown)
            if (!recovery || attempt >= KEY_READ_MAX_ATTEMPTS) throw rateLimitFailure()
          } else if (recovery && ((error.status === undefined && ['NETWORK', 'TIMEOUT'].includes(error.code))
            || [500, 502, 503, 504].includes(error.status))) {
            transportFailure = error.status === undefined || error.status === null
              ? fail(error.code === 'TIMEOUT' ? 'timeout' : 'network', `Connection failed while ${action} (${error.code}).`, { keyId })
              : fail('upstream', `NikoAPI temporarily returned HTTP ${error.status} while ${action}.`, { keyId })
            if (attempt >= KEY_READ_MAX_ATTEMPTS) throw transportFailure
            retryAt = keyNow() + KEY_REQUEST_SPACING_MS * attempt
          } else {
            throw error
          }
        } finally { window.finishedAt = keyNow() }
      }
    }
    window.pending++
    const result = window.tail.then(readWithRecovery).finally(() => { window.pending-- })
    window.tail = result.then(() => {}, () => {})
    return result
  }
  function readKeySecret(pat, keyId, site, recovery = keyRecoveryBudget()) {
    const client = createNikoClient({ baseUrl: site, signal: keyRequestAbort.signal })
    return keySetupRequest(() => client.revealKey(pat, keyId), { site, keyId, action: `reading Key #${keyId}`, recovery })
  }
  async function keyDirectoryFor({ force = false, site = origin, pat: suppliedPat, requiredIds = [], recovery } = {}) {
    const hit = keyDirectoryCache.get(site)
    if (!force && hit && Date.now() - hit.at < KEY_DIRECTORY_TTL_MS) {
      const enabled = new Set(hit.items.filter(key => key.status === 'enabled').map(key => key.id))
      if (requiredIds.every(id => enabled.has(id))) return hit
    }
    const pat = suppliedPat ?? await requirePat(), client = createNikoClient({ baseUrl: site, signal: keyRequestAbort.signal })
    const result = await client.allKeys(pat, { requestPage: load => keySetupRequest(load, { site, recovery }) })
    const entry = { items: result.items.map(directoryKeyMetadata).filter(Boolean), total: result.total, complete: result.complete === true, at: Date.now() }
    if (keyDirectoryCache.size >= 8) keyDirectoryCache.delete(keyDirectoryCache.keys().next().value)
    keyDirectoryCache.set(site, entry)
    return entry
  }
  // Group-picker options are only needed by listKeys, not by Key selection or validation.
  let autoGroupsCache = null
  async function autoGroupsFor({ force = false } = {}) {
    const site = origin, hit = autoGroupsCache
    if (!force && hit?.site === site && Date.now() - hit.at < KEY_DIRECTORY_TTL_MS) return hit
    const pat = await requirePat()
    const auto = await createNikoClient({ baseUrl: site }).autoGroups(pat).catch(() => ({ groups: [], maxCount: null }))
    autoGroupsCache = { ...auto, site, at: Date.now() }
    return autoGroupsCache
  }
  const clearKeyDirectoryCache = (site = null) => {
    if (site) keyDirectoryCache.delete(site)
    else keyDirectoryCache.clear()
    if (!site || autoGroupsCache?.site === site) autoGroupsCache = null
  }
  const SITE_STATUS_TTL_MS = 10 * 60_000
  const siteStatusCache = new Map()
  async function siteStatusFor({ force = false, site = origin } = {}) {
    const hit = siteStatusCache.get(site)
    if (!force && hit && Date.now() - hit.at < SITE_STATUS_TTL_MS) return hit.status
    const status = await createNikoClient({ baseUrl: site }).status()
    if (siteStatusCache.size >= 8) siteStatusCache.delete(siteStatusCache.keys().next().value)
    siteStatusCache.set(site, { status, at: Date.now() })
    return status
  }
  const clearSiteStatusCache = (site = null) => site ? siteStatusCache.delete(site) : siteStatusCache.clear()
  /** Model-only previews reuse the catalogue without also requesting unused quota data. */
  const MODELS_TTL_MS = 60_000
  const modelsCache = new Map()
  async function modelPreviewFor(keyId, credential, { force = false, modelsOnly = false, recovery } = {}) {
    const credentialTag = createHash('sha256').update(String(credential)).digest('hex').slice(0, 16)
    const cacheKey = `${origin}|${keyId}|${credentialTag}`
    const hit = modelsCache.get(cacheKey)
    const freshModels = !force && hit && Date.now() - hit.at < MODELS_TTL_MS
    const freshUsage = !force && hit && Date.now() - hit.usageAt < MODELS_TTL_MS
    if (freshModels && (modelsOnly || freshUsage)) return hit
    const client = createNikoClient({ baseUrl: target('chat'), signal: keyRequestAbort.signal })
    const loadModels = () => client.listModels(credential)
    const modelsRequest = freshModels ? hit.models : loadModels()
    const loadUsage = !modelsOnly && !freshUsage
    const [models, usage] = await Promise.all([modelsRequest, loadUsage ? client.usage(credential).catch(() => null) : hit?.usage ?? null])
    const at = Date.now()
    const entry = { models, at: freshModels ? hit.at : at, usage, usageAt: loadUsage ? at : hit?.usageAt }
    if (modelsCache.size >= 32) modelsCache.delete(modelsCache.keys().next().value)
    modelsCache.set(cacheKey, entry)
    return entry
  }
  /** Site, Key credential or group changes can invalidate all or one Key's preview data. */
  const clearModelsCache = (keyId = null, site = origin) => {
    if (!Number.isSafeInteger(keyId)) { modelsCache.clear(); return }
    const prefix = `${site}|${keyId}|`
    for (const cacheKey of modelsCache.keys()) if (cacheKey.startsWith(prefix)) modelsCache.delete(cacheKey)
  }

  async function requirePat() {
    const store = credentials()
    if (!store) throw fail('no_credentials', 'credential store is unavailable')
    const ref = patRefFor(origin)
    let hit = await store.resolve(ref)
    if (!hit?.value) {
      hit = await store.resolve(legacyPatRefFor(origin))
      if (hit?.value) await store.set(ref, hit.value)
    }
    if (!hit?.value) throw fail('pat_missing', 'save a management token first')
    return hit.value
  }
  async function requireKey(id) {
    const store = credentials()
    if (!store) throw fail('no_credentials', 'credential store is unavailable')
    const hit = await store.resolve(keyRef(id))
    if (hit?.value) return hit.value
    if (state.legacyKeyId === id) {
      const legacy = await store.resolve(API_KEY_ENV)
      if (legacy?.value) {
        await store.set(keyRef(id), legacy.value)
        state.legacyKeyId = null
        await save()
        return legacy.value
      }
    }
    throw fail('key_missing', `stored credential for Key #${id} is missing; select it again`)
  }
  const imageCatalogues = createCatalogueCache()
  const imageClient = () => createImageClient({ baseUrl: target('image') })
  /** Image Keys keep their own credential so rendering never joins the model routes. */
  const imageKeyRow = keyId => state.keyDirectory?.keys?.find(key => key.id === keyId)
    ?? state.selectedKeys.find(key => key.id === keyId)
  /**
   * Resolves the configured image Key: reused when it is a selected Key, otherwise revealed once
   * with the management token and stored under its own credential name.
   */
  function legacyCredentialSites(section, keyId) {
    const entries = state[section]?.catalogues ?? []
    return [...new Set([origin, state[section]?.catalogueSite, ...entries.filter(row => row.keyId === keyId).map(row => row.site)]
      .filter(site => typeof site === 'string' && site.length > 0))]
  }
  async function requireImageKey() {
    const keyId = Number.isSafeInteger(state.image?.keyId) && state.image.keyId > 0 ? state.image.keyId : null
    if (!keyId) throw fail('image_key_missing', 'choose an image key in NikoAPI settings first')
    if (!imageKeyRow(keyId)) throw fail('image_key_missing', `Key #${keyId} is not in the Key directory; refresh the Key list`)
    const store = credentials()
    if (!store) throw fail('no_credentials', 'credential store is unavailable')
    const ref = imageKeyRef(keyId)
    const own = await store.resolve(ref).catch(() => null)
    if (own?.value) return { keyId, secret: own.value }
    for (const site of legacyCredentialSites('image', keyId)) {
      const prior = await store.resolve(legacyImageKeyRef(keyId, site)).catch(() => null)
      if (prior?.value) return { keyId, secret: prior.value }
    }
    // A Key may already have a credential from its regular model connection. Reuse it
    // even if it is no longer in the current selection; never reveal it again needlessly.
    const existing = await store.resolve(keyRef(keyId)).catch(() => null)
    if (existing?.value) return { keyId, secret: existing.value }
    if (state.selectedKeys.some(key => key.id === keyId)) return { keyId, secret: await requireKey(keyId) }
    const secret = await niko().revealKey(await requirePat(), keyId)
    await store.set(ref, secret)
    return { keyId, secret }
  }
  function catalogueEntry(section, keyId, site = origin) {
    return (state[section]?.catalogues ?? []).find(row => row.site === site && row.keyId === keyId) ?? null
  }
  function cacheCatalogue(section, keyId, models, model, at = new Date().toISOString()) {
    const rows = state[section].catalogues.filter(row => !(row.site === origin && row.keyId === keyId))
    rows.push({ site: origin, keyId, models, model: model ?? '', at })
    state[section] = { ...state[section], catalogues: rows.slice(-40), catalogueKeyId: keyId, catalogueSite: origin, models, model: model ?? '', at }
  }
  const videoClient = (site = target('video')) => createVideoClient({ baseUrl: site })
  async function requireVideoKey(keyId = state.video?.keyId, site = origin) {
    if (!Number.isSafeInteger(keyId) || keyId <= 0) throw fail('video_key_missing', 'choose a video key in NikoAPI settings first')
    const store = credentials()
    if (!store) throw fail('no_credentials', 'credential store is unavailable')
    const ref = videoKeyRef(keyId)
    const own = await store.resolve(ref).catch(() => null)
    if (own?.value) return own.value
    for (const legacySite of legacyCredentialSites('video', keyId)) {
      const prior = await store.resolve(legacyVideoKeyRef(keyId, legacySite)).catch(() => null)
      if (prior?.value) return prior.value
    }
    const existing = await store.resolve(keyRef(keyId)).catch(() => null)
    if (existing?.value) return existing.value
    const known = state.keyDirectory?.keys?.some(row => row.id === keyId) || state.selectedKeys.some(row => row.id === keyId)
    if (site !== origin) throw fail('video_key_missing', `stored video credential for Key #${keyId} on its original site is missing`)
    if (!known) throw fail('video_key_missing', `Key #${keyId} is not in this site's Key directory; refresh the Key list`)
    const secret = await niko().revealKey(await requirePat(), keyId)
    await store.set(ref, secret)
    return secret
  }
  async function videoCatalogueFor({ force = false } = {}) {
    const keyId = Number.isSafeInteger(state.video?.keyId) && state.video.keyId > 0 ? state.video.keyId : null
    if (!keyId) return { keyId: null, rows: [], at: null, model: '' }
    const cached = catalogueEntry('video', keyId)
    const withPrices = async models => {
      const pricing = await pricingFor().catch(() => null)
      // Without a price table there is nothing to re-price: keep the cached labels instead of
      // replacing known prices with "unknown" during a temporary outage.
      if (!pricing || !Array.isArray(pricing.rows) || pricing.rows.length === 0) return null
      const key = imageKeyRow(keyId)
      return priceVideoModels({ models, pricingRows: pricing.rows, groupRatio: pricing.groupRatio,
        keyGroup: key?.group, autoGroups: key?.autoGroups })
    }
    if (!force && cached?.at) {
      // Cached "价格未知" rows (or labels from an older build) are re-priced once the price table
      // can explain them; up-to-date priced rows are served without a network request.
      const stale = cached.models.some(videoPriceNeedsRefresh)
      if (!stale) return { keyId, rows: cached.models, at: cached.at, model: cached.model }
      const rows = await withPrices(cached.models)
      if (!rows) return { keyId, rows: cached.models, at: cached.at, model: cached.model }
      if (JSON.stringify(rows) !== JSON.stringify(cached.models)) {
        cacheCatalogue('video', keyId, rows, cached.model, cached.at)
        await save()
      }
      return { keyId, rows, at: cached.at, model: cached.model }
    }
    const secret = await requireVideoKey(keyId)
    const key = imageKeyRow(keyId)
    const [availableModels, pricing] = await Promise.all([
      videoClient().listModels(secret),
      pricingFor().catch(() => null),
    ])
    const rows = priceVideoModels({ models: availableModels, pricingRows: pricing?.rows, groupRatio: pricing?.groupRatio,
      keyGroup: key?.group, autoGroups: key?.autoGroups })
    const selected = rows.some(row => row.id === state.video.model) ? state.video.model : rows[0]?.id ?? ''
    const at = new Date().toISOString()
    cacheCatalogue('video', keyId, rows, selected, at)
    state.video.model = selected
    await save()
    return { keyId, rows, at, model: selected }
  }
  async function describeVideo() {
    const keyId = Number.isSafeInteger(state.video?.keyId) && state.video.keyId > 0 ? state.video.keyId : null
    const cached = keyId ? catalogueEntry('video', keyId) : null
    const credential = keyId ? await Promise.all([
      credentials()?.describe(videoKeyRef(keyId)).catch(() => ({ configured: false })),
      credentials()?.describe(legacyVideoKeyRef(keyId, origin)).catch(() => ({ configured: false })),
    ]) : []
    return { keyId, model: state.video?.model ?? '', dir: state.image?.dir ?? '',
      models: cached?.models ?? [], at: cached?.at ?? null, keyConfigured: credential.some(row => row?.configured === true),
      tasks: (state.video?.tasks ?? []).map(task => ({ ...task })) }
  }
  async function saveVideoConfig({ keyId, model }) {
    const previous = state.video.keyId
    if (keyId !== undefined) {
      if (keyId === null) state.video.keyId = null
      else if (!Number.isSafeInteger(keyId) || keyId <= 0 || !imageKeyRow(keyId)) throw fail('bad_input', 'the video key id must be in this site\'s Key directory')
      else state.video.keyId = keyId
      if (previous !== state.video.keyId) {
        const entry = catalogueEntry('video', state.video.keyId)
        state.video.model = entry?.model ?? ''
      }
    }
    if (model !== undefined) {
      if (typeof model !== 'string' || model.length > 512) throw fail('bad_input', 'the default video model must be a short string')
      state.video.model = model.trim()
      const entry = catalogueEntry('video', state.video.keyId)
      if (entry) entry.model = state.video.model
    }
    await save()
    return describeVideo()
  }
  function videoQuoteParams(normalized, referenceSignature, referenceVideoSignature) {
    return {
      aspect: normalized.aspect, seconds: normalized.seconds, resolution: normalized.resolution,
      referencesCount: normalized.referencesCount, referenceMode: normalized.referenceMode, referenceSignature,
      referenceVideoCount: normalized.referenceVideoCount, referenceVideoSeconds: normalized.referenceVideoSeconds, referenceVideoSignature,
      ...(normalized.protocol === HAPPY_WAN_MODEL ? {
        ratio: normalized.ratio, duration: normalized.duration, generateAudio: normalized.generateAudio,
        watermark: normalized.watermark, referenceAudioCount: normalized.referenceAudioCount,
      } : {}),
    }
  }
  function videoPriceEstimate(model, normalized, pricing, key) {
    return decorateHappyWanEstimate(estimateVideoPrice({ modelId: model, resolution: normalized.resolution, seconds: normalized.seconds,
      referenceVideoSeconds: normalized.referenceVideoSeconds, pricingRows: pricing.rows, groupRatio: pricing.groupRatio,
      keyGroup: key.group, autoGroups: key.autoGroups }), normalized)
  }
  async function videoEstimateInput(input = {}) {
    const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : state.video.model
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
    if (!prompt) throw fail('bad_input', 'a video prompt is required')
    if (model === HAPPY_WAN_MODEL) {
      const limits = await videoClient().happyWanUploadLimits()
      const prepared = await prepareHappyWanRequest({ ...input, model, prompt }, { limits })
      return { model, normalized: prepared.normalized, referenceImages: [], referenceSignature: prepared.signature,
        referenceVideoSignature: prepared.videoSignature, referenceOrder: prepared.order,
        referenceOrderConfirmed: input.referenceOrderConfirmed === true, mediaFiles: prepared.media }
    }
    if (['edit', 'extend'].includes(input.referenceMode)) throw fail('bad_input', 'referenceMode edit and extend are supported only by happywan')
    if (input.referenceAudioPaths !== undefined || input.ratio !== undefined || input.generateAudio !== undefined || input.watermark !== undefined) {
      throw fail('bad_input', 'ratio, generateAudio, watermark and referenceAudioPaths are HappyWan-only parameters')
    }
    if (Object.hasOwn(input, 'referenceImages')) throw fail('bad_input', 'pass local image file paths, not image bytes')
    const references = await loadImageReferences(input.referenceImagePaths)
    const referenceVideos = await loadVideoReferences(input.referenceVideos)
    const referenceMode = input.referenceMode ?? (references.dataUrls.length === 1 ? 'start_end' : references.dataUrls.length ? undefined : 'none')
    if (references.dataUrls.length > 1 && !referenceMode) throw fail('bad_input', 'choose start_end or references mode for multiple images')
    const hasUnmeasuredLocalVideo = referenceVideos.order.some(row => row.source === 'local' && row.durationSeconds === null)
    const referenceVideoSecondsInput = hasUnmeasuredLocalVideo ? undefined : input.referenceVideoSeconds
    const normalized = normalizeVideoRequest({ ...input, prompt, referenceImages: references.dataUrls, referenceMode, model,
      referenceVideoUrls: referenceVideos.urls, referenceVideoDurations: referenceVideos.order.map(row => row.durationSeconds),
      // If a local MP4/MOV has no readable duration metadata, suppress a URL-only duration override
      // rather than accidentally omitting that local clip from the input_seconds quote.
      referenceVideoSeconds: referenceVideoSecondsInput })
    const referenceOrder = [...references.order.map(row => ({ ...row, type: 'image' })), ...referenceVideos.order]
      .map((row, index) => ({ ...row, position: index + 1 }))
    return { model, normalized, referenceImages: references.dataUrls, referenceSignature: references.signature,
      referenceVideoUrls: referenceVideos.urls, referenceVideoDurations: referenceVideos.order.map(row => row.durationSeconds),
      referenceVideoSecondsInput, referenceVideoSignature: referenceVideos.signature, referenceOrder,
      referenceOrderConfirmed: input.referenceOrderConfirmed === true, mediaFiles: [] }
  }
  async function currentVideoPricing(keyId, site, { force = false } = {}) {
    const pat = await requirePat()
    // Quote creation can reuse the short-lived table/directory; paid submission forces both so
    // a tariff or Key-group change between estimate and confirmation invalidates the quote.
    const [pricing, directory] = await Promise.all([
      pricingFor({ force }).catch(() => null),
      keyDirectoryFor({ force, site: origin, pat }),
    ])
    if (!pricing || pricing.stale) throw fail('upstream', 'the price table is unavailable or stale; the video estimate cannot be verified')
    const key = directory.items.find(row => row.id === keyId)
    if (!key) throw fail('bad_input', 'the selected video Key is no longer available on this site')
    return { pricing, key }
  }
  async function createVideoQuote(input = {}) {
    const { model, normalized, referenceImages, referenceSignature, referenceVideoSignature, referenceOrder, referenceOrderConfirmed } = await videoEstimateInput(input)
    const catalogue = await videoCatalogueFor()
    if (!catalogue.rows.some(row => row.id === model)) throw fail('bad_input', 'choose a model from the current video Key list')
    const keyId = state.video.keyId, site = origin
    if (!keyId) throw fail('bad_input', 'select a video Key before requesting an estimate')
    const { pricing, key } = await currentVideoPricing(keyId, site)
    const estimate = videoPriceEstimate(model, normalized, pricing, key)
    const pricingVersion = priceFingerprint({ modelId: model, pricingRows: pricing.rows, groupRatio: pricing.groupRatio,
      keyGroup: key.group, autoGroups: key.autoGroups })
    const quoteId = randomUUID()
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString()
    const params = videoQuoteParams(normalized, referenceSignature, referenceVideoSignature)
    videoQuotes.set(quoteId, { site: target('video'), keyId, model, prompt: typeof input.prompt === 'string' ? input.prompt.trim() : '', params, estimate, pricingVersion, expiresAt })
    for (const [id, quote] of videoQuotes) if (Date.parse(quote.expiresAt) < Date.now()) videoQuotes.delete(id)
    while (videoQuotes.size > 100) videoQuotes.delete(videoQuotes.keys().next().value)
    const requiresOrderConfirmation = referenceOrder.length > 1 && !referenceOrderConfirmed
    const happyWan = normalized.protocol === HAPPY_WAN_MODEL
    return { quoteId, expiresAt, model, estimate,
      capabilities: happyWan ? happyWanCapabilities(normalized.uploadLimits) : videoCapabilities(model),
      params: { resolution: normalized.resolution, seconds: happyWan ? normalized.duration : normalized.seconds,
        ...(happyWan ? { billedSeconds: normalized.seconds, ratio: normalized.ratio, duration: normalized.duration,
          generateAudio: normalized.generateAudio, watermark: normalized.watermark, multipart: normalized.multipart } : {}),
        aspect: normalized.aspect, referenceMode: normalized.referenceMode, referenceOrder,
        referencesCount: normalized.referencesCount, referenceVideoCount: normalized.referenceVideoCount,
        referenceVideoSeconds: normalized.referenceVideoSeconds,
        ...(happyWan ? { referenceAudioCount: normalized.referenceAudioCount } : {}) }, requiresOrderConfirmation,
      referenceOrderConfirmed: referenceOrder.length <= 1 || referenceOrderConfirmed }
  }
  async function estimateVideo(input = {}) { return createVideoQuote(input) }
  async function submitVideo(input = {}, exec = {}) {
    if (exec?.signal?.aborted) throw fail('operation_failed', 'video request was cancelled before submission')
    if (input.confirmed !== true || typeof input.quoteId !== 'string') {
      return { requiresConfirmation: true, ...(await createVideoQuote(input)) }
    }
    const quote = videoQuotes.get(input.quoteId)
    if (!quote || Date.parse(quote.expiresAt) <= Date.now()) throw fail('bad_input', 'video estimate expired or not found; request a fresh estimate first')
    const { model, normalized, referenceImages, referenceSignature, referenceVideoUrls, referenceVideoDurations, referenceVideoSecondsInput, referenceVideoSignature, referenceOrder, referenceOrderConfirmed, mediaFiles } = await videoEstimateInput(input)
    const params = videoQuoteParams(normalized, referenceSignature, referenceVideoSignature)
    if (referenceOrder.length > 1 && input.confirmed === true && !referenceOrderConfirmed) throw fail('bad_input', 'confirm the displayed image/video/audio reference order with the user before submitting')
    if (quote.site !== target('video') || quote.keyId !== state.video.keyId || quote.model !== model || quote.prompt !== normalized.prompt || JSON.stringify(quote.params) !== JSON.stringify(params)) {
      throw fail('bad_input', 'video estimate no longer matches the current site, Key, model or request; request a fresh estimate')
    }
    const catalogue = await videoCatalogueFor()
    if (!catalogue.rows.some(row => row.id === model)) throw fail('bad_input', 'choose a model from the current video Key list')
    const keyId = state.video.keyId, site = origin
    const { pricing, key } = await currentVideoPricing(keyId, site, { force: true })
    const currentEstimate = videoPriceEstimate(model, normalized, pricing, key)
    const currentFingerprint = priceFingerprint({ modelId: model, pricingRows: pricing.rows, groupRatio: pricing.groupRatio,
      keyGroup: key.group, autoGroups: key.autoGroups })
    if (currentFingerprint !== quote.pricingVersion || JSON.stringify(currentEstimate) !== JSON.stringify(quote.estimate)) {
      videoQuotes.delete(input.quoteId)
      return { requiresConfirmation: true, pricingChanged: true, ...(await createVideoQuote({ ...input, quoteId: undefined, confirmed: undefined })) }
    }
    videoQuotes.delete(input.quoteId)
    const secret = await requireVideoKey(keyId, site)
    const now = new Date().toISOString()
    const task = { id: '', upstreamId: '', site: quote.site, keyId, model, prompt: normalized.prompt, status: 'unknown', progress: null,
      createdAt: now, submittedAt: now, completedAt: null, downloadedAt: null, updatedAt: now, expiresAt: null, localPath: '', error: 'submission outcome unknown; do not resubmit automatically',
      estimatedCost: quote.estimate, actualCost: null, nextPollAt: null, monitorAttempts: 0,
      params }
    try {
      const result = normalized.protocol === HAPPY_WAN_MODEL
        ? await videoClient(quote.site).submitHappyWan(secret, normalized.fields, mediaFiles)
        : await videoClient(quote.site).submit(secret, { ...input, model, referenceImages, referenceVideoUrls,
          referenceVideoDurations, referenceVideoSeconds: referenceVideoSecondsInput, referenceMode: normalized.referenceMode })
      task.id = result.id; task.upstreamId = result.id; task.status = result.status; task.progress = result.progress; task.expiresAt = result.expiresAt; task.error = ''
      task.completedAt = result.status === 'completed' ? now : null
      task.nextPollAt = result.status === 'completed' ? null : new Date(Date.now() + 15_000).toISOString()
    } catch (error) {
      if (error?.code === 'upstream_rejected' || [400, 422].includes(error?.status)) {
        task.id = `failed-${randomUUID()}`
        task.status = 'failed'
        task.error = String(error.message ?? 'video request was rejected').slice(0, 500)
        task.updatedAt = new Date().toISOString()
        task.nextPollAt = null
        state.video.tasks = [task, ...state.video.tasks].slice(0, 30)
        await save()
        return { task: { ...task }, submissionFailed: true }
      }
      if (error?.code !== 'submission_unknown' && error?.code !== 'timeout' && error?.code !== 'network') throw error
      task.id = `unknown-${randomUUID()}`
      task.status = 'unknown'
      task.error = 'the submit request may have reached the site, but no task id was received; check the site before trying again'
      state.video.tasks = [task, ...state.video.tasks].slice(0, 30)
      await save()
      return { task: { ...task }, submissionUnknown: true }
    }
    state.video.tasks = [task, ...state.video.tasks.filter(row => row.id !== task.id)].slice(0, 30)
    await save()
    return { task: { ...task }, estimate: quote.estimate }
  }
  async function updateVideoStatus({ id }) {
    if (typeof id !== 'string' || !id) throw fail('bad_input', 'a video task id is required')
    const task = state.video.tasks.find(row => row.id === id)
    if (!task) throw fail('bad_input', 'video task was not found in local history')
    if (!task.upstreamId) return { task: { ...task } }
    const secret = await requireVideoKey(task.keyId, task.site)
    let result
    try { result = await videoClient(task.site).status(secret, task.upstreamId) }
    catch (error) {
      if (error?.code === 'upstream_rejected' || [400, 404, 422].includes(error?.status)) {
        task.status = 'failed'
        task.error = String(error.message ?? 'upstream task could not be read').slice(0, 500)
        task.updatedAt = new Date().toISOString()
        task.nextPollAt = null
        task.monitorAttempts = 0
        await save()
        return { task: { ...task } }
      }
      throw error
    }
    const previousStatus = task.status
    task.status = result.status; task.progress = result.progress; task.expiresAt = result.expiresAt ?? task.expiresAt
    if (result.actualCost) task.actualCost = result.actualCost
    if (result.status === 'completed' && !task.completedAt) {
      task.completedAt = new Date().toISOString()
      const start = Date.parse(task.submittedAt ?? task.createdAt), end = Date.parse(task.completedAt)
      task.elapsedMs = Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : null
    }
    task.error = result.error; task.updatedAt = new Date().toISOString()
    task.monitorAttempts = 0
    task.nextPollAt = task.status === 'unknown' ? new Date(Date.now() + UNKNOWN_TASK_POLL_MS).toISOString()
      : ['queued', 'in_progress'].includes(task.status) ? new Date(Date.now() + 15_000).toISOString() : null
    if (previousStatus !== 'completed' && task.status === 'completed') task.error = ''
    await save()
    return { task: { ...task } }
  }
  function videoTaskReport(task) {
    const elapsedMs = task.elapsedMs ?? (() => {
      const start = Date.parse(task.submittedAt ?? task.createdAt), end = Date.parse(task.completedAt)
      return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : null
    })()
    return { task: { ...task }, file: task.localPath || '', elapsedMs,
      estimatedCost: task.estimatedCost ?? { known: false, label: '费用未知', detail: '' },
      actualCost: task.actualCost ?? null,
      costReport: task.actualCost ? '上游实际扣费' : '实际扣费未提供；仅有生成前估算' }
  }
  async function downloadVideo({ id }, exec = {}) {
    if (typeof id !== 'string' || !id) throw fail('bad_input', 'a video task id is required')
    const task = state.video.tasks.find(row => row.id === id)
    if (!task || !task.upstreamId) throw fail('bad_input', 'video task has no retrievable upstream task id')
    if (task.status !== 'completed') throw fail('bad_input', 'video is not complete yet; refresh task status')
    if (task.localPath) return videoTaskReport(task)
    if (exec?.signal?.aborted) throw fail('operation_failed', 'video download was cancelled')
    const secret = await requireVideoKey(task.keyId, task.site)
    const bytes = await videoClient(task.site).content(secret, task.upstreamId)
    const path = await saveVideo(bytes, { dir: state.image.dir, baseDir: exec?.cwd ?? process.cwd(), at: new Date(task.createdAt ?? Date.now()), taskId: task.upstreamId })
    task.localPath = path; task.downloadedAt = new Date().toISOString(); task.updatedAt = task.downloadedAt; task.error = ''
    await save()
    return videoTaskReport(task)
  }
  async function clearCompletedVideoTasks() {
    const before = state.video.tasks ?? []
    const isTerminal = task => ['completed', 'failed'].includes(task.status)
    const removed = before.filter(isTerminal).length
    if (!removed) return { removed: 0, tasks: before.map(task => ({ ...task })) }
    state.video.tasks = before.filter(task => !isTerminal(task))
    await save()
    return { removed, tasks: state.video.tasks.map(task => ({ ...task })) }
  }
  async function configureVideoKey({ keyId }) {
    const result = await saveVideoConfig({ keyId })
    if (keyId !== null && keyId !== undefined) {
      const secret = await requireVideoKey(Number(keyId), origin)
      await credentials().set(videoKeyRef(Number(keyId), origin), secret)
      await videoCatalogueFor()
    }
    return describeVideo()
  }
  function lineInfo() {
    return { official: advertised(origin, { apiInfo: state.lines.official }), custom: state.lines.custom,
      chat: target('chat'), image: target('image'), video: target('video') }
  }
  async function getLines() {
    const status = await siteStatusFor({ force: true })
    return { ...lineInfo(), official: advertised(origin, status) }
  }
  async function saveLines(input) {
    const previous = state.lines
    const status = await siteStatusFor().catch(() => null)
    const next = planLines(previous, input, origin, advertised(origin, status))
    state.lines = next
    try {
      if (next.chat !== previous.chat && state.registration.routes.length) await writeRoutes(entriesFor())
      for (const type of ['image', 'video']) if (next[type] !== previous[type]) {
        state[type] = { ...state[type], models: [], catalogues: [], at: null }
      }
      clearModelsCache(); imageCatalogues.clear(); videoQuotes.clear(); bump()
      await save()
    } catch (error) {
      state.lines = previous
      if (state.registration.routes.length && next.chat !== previous.chat) await writeRoutes(entriesFor())
      throw error
    }
    return describe()
  }
  /** The Key's own /v1/models filtered by the public price table; restored from persisted per-site/key cache. */
  async function imageCatalogueFor({ force = false } = {}) {
    const keyId = Number.isSafeInteger(state.image?.keyId) && state.image.keyId > 0 ? state.image.keyId : null
    if (!keyId) return { keyId: null, group: '', rows: [], at: null, model: null }
    const persisted = catalogueEntry('image', keyId)
    const cached = force ? null : imageCatalogues.read(`${origin}|${keyId}`)
    if (cached) return cached
    if (!force && persisted?.at) {
      const hydrated = { keyId, group: imageKeyRow(keyId)?.group ?? '', rows: persisted.models, at: persisted.at, model: persisted.model }
      imageCatalogues.write(`${origin}|${keyId}`, hydrated)
      return hydrated
    }
    const { secret } = await requireImageKey()
    const client = imageClient()
    const [models, pricing] = await Promise.all([client.listModels(secret), pricingFor({}, 'anonymous')])
    const keyRow = imageKeyRow(keyId)
    const rows = imageCatalogue({ models, pricingRows: pricing.rows, groupRatio: pricing.groupRatio, keyGroup: keyRow?.group })
    const model = pickImageModel(rows, persisted?.model || state.image.model)
    const at = new Date().toISOString()
    cacheCatalogue('image', keyId, rows, model, at)
    state.image.model = model ?? ''
    await save()
    const value = { keyId, group: keyRow?.group ?? '', rows, at, model }
    return imageCatalogues.write(`${origin}|${keyId}`, value)
  }
  async function describeImage() {
    const keyId = Number.isSafeInteger(state.image?.keyId) && state.image.keyId > 0 ? state.image.keyId : null
    const keyRow = imageKeyRow(keyId)
    const credential = keyId ? await Promise.all([imageKeyRef(keyId), keyRef(keyId), ...legacyCredentialSites('image', keyId).map(site => legacyImageKeyRef(keyId, site))]
      .map(ref => credentials()?.describe(ref).catch(() => ({ configured: false })))) : []
    const cached = keyId ? (catalogueEntry('image', keyId) ?? imageCatalogues.read(`${origin}|${keyId}`)) : null
    const selectedIds = new Set(state.selectedKeys.map(key => key.id))
    const directory = state.keyDirectory?.keys ?? []
    return {
      keyId, keyName: keyRow?.name ?? '', keyGroup: keyRow?.group ?? '', keyConfigured: credential.some(row => row?.configured === true),
      model: state.image?.model ?? '', dir: state.image?.dir ?? '', at: cached?.at ?? null,
      models: cached?.rows ?? cached?.models ?? [],
      keys: (directory.length ? directory : state.selectedKeys)
        .map(key => ({ id: key.id, name: key.name, group: key.group, status: key.status, selected: selectedIds.has(key.id) })),
    }
  }
  async function saveImageConfig({ keyId, model, dir }) {
    const previous = state.image.keyId
    if (keyId !== undefined) {
      if (keyId === null) state.image.keyId = null
      else if (!Number.isSafeInteger(keyId) || keyId <= 0) throw fail('bad_input', 'the image key id must be a positive integer')
      else if (!imageKeyRow(keyId)) throw fail('bad_input', `Key #${keyId} is not in the Key directory; refresh the Key list`)
      else state.image.keyId = keyId
      if (previous !== state.image.keyId) {
        imageCatalogues.clear()
        state.image.model = catalogueEntry('image', state.image.keyId)?.model ?? ''
      }
    }
    if (model !== undefined) {
      if (typeof model !== 'string' || model.length > 256) throw fail('bad_input', 'the default image model must be a short string')
      state.image.model = model.trim()
      const entry = catalogueEntry('image', state.image.keyId)
      if (entry) entry.model = state.image.model
    }
    if (dir !== undefined) {
      if (typeof dir !== 'string' || dir.length > 1024) throw fail('bad_input', 'the output directory must be a string under 1024 characters')
      state.image.dir = dir.trim()
    }
    await save()
    return describeImage()
  }
  function section(ns) { return settings()?.describe?.({ redactSecrets: true })?.find(row => row.ns === ns) }
  function providerNamespace() { return findProvidersNamespace(ctx.get('llm')?.listConfigurableProviders?.()) }
  function protocolIdentityFor(key) {
    return JSON.stringify([key?.group ?? '', key?.group === 'auto' ? [...(key.autoGroups ?? [])].sort() : [], key?.crossGroupRetry === true])
  }
  function protocolEntries(keys = state.selectedKeys, confirmed = state.confirmed) {
    return keys.filter(key => key.status === 'enabled').map(key => {
      const rows = confirmed.filter(row => row.keyId === key.id)
      return { keyId: key.id, name: `${key.name} · ${key.group || 'inherited'} · #${key.id}`,
        modelIds: rows.map(row => row.modelId), models: rows.map(row => ({ id: row.modelId, supportedEndpoints: row.supportedEndpoints,
          protocols: row.protocolIdentity === protocolIdentityFor(key) ? row.protocols : ['openai-completions'],
          reasoningEffortsDeclared: row.reasoningEffortsDeclared === true,
          ...modelCapabilities(row) })) }
    }).filter(row => row.modelIds.length)
  }
  function entriesFor(keys = state.selectedKeys, confirmed = state.confirmed) {
    return protocolEntries(keys, confirmed)
  }
  function hasObsoleteOwnedRoutes() {
    const desired = new Set(routeEntries(entriesFor()).map(entry => entry.providerId))
    return state.registration.routes.some(id => !desired.has(id))
  }
  function describeRegistration() {
    const ns = providerNamespace()
    const entries = protocolEntries()
    const status = ns ? registrationStatus(section(ns)?.value, entries, target('chat')) : { registered: false, routes: [], missing: [] }
    const routes = routeEntries(entries)
    const routeByModel = new Map()
    for (const route of routes) for (const modelId of route.modelIds) {
      const key = pair(route.keyId, modelId)
      routeByModel.set(key, [...(routeByModel.get(key) ?? []), route.providerId])
    }
    const registered = new Set(status.routes)
    const models = state.confirmed.map(row => {
      const modelRoutes = (routeByModel.get(pair(row.keyId, row.modelId)) ?? []).filter(id => registered.has(id))
      return { route: modelRoutes[0] ?? keyRoute(row.keyId), routes: modelRoutes, id: row.modelId }
    })
    const count = models.filter(row => row.routes.length > 0).length
    return { supported: ns !== null, ...status, count, routeCount: status.routes.length, models, ns: ns || '',
      lastStatus: state.registration.lastStatus, lastMessage: state.registration.lastMessage }
  }
  /** CAS and readback protect unrelated routes and concurrent settings edits. */
  async function writeRoutes(entries) {
    const ns = state.registration.ns || providerNamespace()
    if (!ns) {
      if (entries.length === 0 && state.registration.routes.length === 0) return
      throw fail('llm_unavailable', 'the pi-ai settings namespace is unavailable')
    }
    const service = settings()
    const before = section(ns)
    if (!before || typeof service?.mutate !== 'function') throw fail('llm_unavailable', 'pi-ai requires the settings mutate API')
    const providers = before.value?.providers ?? {}
    const owned = state.registration.routes
    const plan = planRoutes(owned, entries, target('chat'))
    for (const id of Object.keys(plan.routes)) {
      if (Object.hasOwn(providers, id) && !owned.includes(id)) throw fail('route_conflict', `provider ${id} already exists and is not owned by this plugin`)
    }
    const removed = plan.removed.filter(id => Object.hasOwn(providers, id))
    const ops = removed.map(id => ({ op: 'unset', path: ['providers', id] }))
    for (const [id, value] of Object.entries(plan.routes)) ops.push({ op: 'set', path: ['providers', id], value })
    if (ops.length) {
      ownRouteRevision = { ns, revision: before.revision + 1 }
      try { await service.mutate(ns, ops, before.revision) }
      catch (error) { ownRouteRevision = null; throw error }
    }
    state.registration = { ...state.registration, routes: Object.keys(plan.routes), ns }
    await save()
    const after = section(ns)?.value
    const status = registrationStatus(after, entries, target('chat'))
    if ((entries.length && !status.registered) || removed.some(id => Object.hasOwn(after?.providers ?? {}, id))) {
      throw fail('registration_unverified', 'provider route readback did not match; retry after refreshing settings')
    }
    state.registration = { routes: Object.keys(plan.routes), ns, at: new Date().toISOString(),
      lastStatus: entries.length ? 'registered' : 'unregistered', lastMessage: '' }
    await save()
  }

  function costFacts() {
    const service = meter ?? ctx.get('costMeter')
    return !service ? { available: false, reason: 'not-installed' }
      : typeof service.registerPriceCalculator !== 'function' || typeof service.getLocalState !== 'function'
        ? { available: false, reason: 'unsupported' } : { available: meter === service, reason: meter === service ? undefined : 'waiting' }
  }
  function costDescription() {
    return { ...costFacts(), automatic: true, enabled: true, refreshMinutes: state.costBinding.refreshMinutes,
      registeredCount: slots.size, confirmedCount: state.confirmed.length,
      conflicts: state.costBinding.conflicts ?? [], unavailable: state.costBinding.unavailable ?? [],
      status: state.costBinding.lastStatus, message: state.costBinding.lastMessage, boundAt: state.costBinding.boundAt }
  }
  /** Pure local read; opening Settings never lists remote Keys or starts a refresh. */
  async function describe() {
    const store = credentials()
    const pat = await store?.describe(patRefFor(origin)).catch(() => ({ configured: false }))
    const keys = []
    for (const key of state.selectedKeys) {
      const info = await store?.describe(keyRef(key.id)).catch(() => ({ configured: false }))
      keys.push({ ...key, credentialConfigured: info?.configured === true || state.legacyKeyId === key.id })
    }
    return { site: { origin, name: 'NikoAPI', version: state.site?.version ?? '', currency: state.site?.currency ?? '', quotaPerUnit: state.site?.quotaPerUnit ?? 500_000 },
      connection: { managementToken: { configured: pat?.configured === true, writable: pat?.writable !== false }, keys, primaryKeyId: keys[0]?.id ?? null },
      keyDirectory: { ...state.keyDirectory, selectedKeys: state.selectedKeys },
      confirmed: state.confirmed, cost: costDescription(), lastSyncedAt: state.lastSyncedAt, modelRegistration: describeRegistration(),
      lines: lineInfo(), image: await describeImage(), video: await describeVideo() }
  }
  function removeSlot(id) {
    const slot = slots.get(id)
    if (!slot) return
    slot.active = false
    slots.delete(id)
    try { slot.dispose() } catch { ctx.logger?.warn?.('nikoapi: calculator cleanup failed') }
  }
  function clearCalculators() { for (const id of [...slots.keys()]) removeSlot(id) }
  function validSnapshot(row) {
    const key = state.selectedKeys.find(key => key.id === row.keyId)
    return key?.status === 'enabled' && row.keyIdentity === keyPriceIdentity(key)
      && state.confirmed.some(model => pair(model.keyId, model.modelId) === pair(row.keyId, row.modelId))
  }
  function prunePrices() {
    state.priceSnapshots = state.priceSnapshots.filter(validSnapshot)
    const wanted = new Set(routeEntries(entriesFor()).flatMap(entry => entry.models.map(model => pair(entry.keyId, model.id))))
    for (const id of slots.keys()) if (!wanted.has(id)) removeSlot(id)
  }
  function cachePrices(snapshot) {
    const old = new Map(state.priceSnapshots.filter(validSnapshot).map(row => [pair(row.keyId, row.modelId), row]))
    const next = []
    for (const row of state.confirmed) {
      const key = state.selectedKeys.find(key => key.id === row.keyId)
      if (key?.status !== 'enabled') continue
      const source = snapshot.keys.find(entry => entry.id === row.keyId)
      const model = source?.models.find(entry => entry.modelId === row.modelId)
      // Network failure retains the last known rate only for the unchanged Key/group identity.
      if (!source?.modelsLoaded || source.priceTableLoaded === false) {
        if (model || !source?.modelsLoaded) {
          const prior = old.get(pair(row.keyId, row.modelId))
          if (prior) next.push(prior)
        }
        continue
      }
      if (model && usablePrice(model.price, Date.parse(snapshot.at))) next.push({ keyId: row.keyId, modelId: row.modelId,
        keyIdentity: keyPriceIdentity(key), price: model.price, at: snapshot.at })
    }
    state.priceSnapshots = next
    prunePrices()
  }
  /** Register calculators and reconcile the balance query, never rewrite prices or bills. */
  async function syncCosts({ stale = false } = {}) {
    prunePrices()
    // Reconcile the one-provider-per-Key route even when the cost-meter service is absent.
    // This also removes legacy protocol-suffix routes recorded as plugin-owned.
    const entries = entriesFor()
    let registration = describeRegistration()
    const wantedRouteIds = routeEntries(entries).map(entry => entry.providerId).sort()
    const recordedRouteIds = [...new Set(state.registration.routes)].sort()
    const ownershipNeedsReconcile = JSON.stringify(wantedRouteIds) !== JSON.stringify(recordedRouteIds)
    const needsRouteWrite = registration.supported && (ownershipNeedsReconcile
      || (entries.length > 0 && (!registration.registered || registration.missing.length > 0)))
    if (needsRouteWrite) {
      try {
        await writeRoutes(entries)
        registration = describeRegistration()
      } catch { registration = describeRegistration() }
    }
    const service = meter
    const epoch = meterEpoch
    if (!service || !costFacts().available) {
      clearCalculators()
      state.costBinding = { ...state.costBinding, registeredCount: 0, conflicts: [], unavailable: [], lastStatus: 'waiting',
        lastMessage: 'waiting for cost-meter 1.9.78 or later' }
      await save()
      return costDescription()
    }
    if (!state.confirmed.length) {
      clearCalculators()
      state.costBinding = { ...state.costBinding, registeredCount: 0, conflicts: [], unavailable: [], lastStatus: 'waiting',
        lastMessage: 'select and confirm models to start automatic pricing' }
      await save()
      return costDescription()
    }
    let current
    try { current = await service.getLocalState() }
    catch { current = null }
    if (disposed || meter !== service || meterEpoch !== epoch) return costDescription()
    if (!current?.config || typeof current.config !== 'object') {
      clearCalculators()
      meterConfig = null
      state.costBinding = { ...state.costBinding, registeredCount: 0, lastStatus: 'error', lastMessage: 'cost configuration is unavailable; user price conflicts could not be checked' }
      await save()
      return costDescription()
    }
    meterConfig = current.config
    if (typeof service.updateConfig === 'function' && meterConfig.billionContextEnabled === true && billionContextEpoch !== epoch) {
      billionContextEpoch = epoch
      try {
        await service.updateConfig({ billionContextEnabled: false })
        meterConfig = { ...meterConfig, billionContextEnabled: false }
        ctx.logger?.info?.('nikoapi: billion-context assistance disabled for cost-meter billing')
      } catch { /* the switch is advisory; price calculators keep working without it */ }
    }
    if (typeof service.updateConfig === 'function') {
      const planned = planBalanceBinding(meterConfig, { origin, refreshMinutes: state.costBinding.refreshMinutes,
        ownedBalance: state.costBinding.balance, credentialVar: patRefFor(origin), officialOrigins: state.lines.official.map(row => row.url) })
      if (planned.changed && planned.patch) {
        try {
          await service.updateConfig(planned.patch)
          meterConfig = { ...meterConfig, ...planned.patch }
          state.costBinding = { ...state.costBinding, balance: planned.balance }
          ctx.logger?.info?.(planned.deduplicated ? 'nikoapi: merged duplicate generated account balance queries' : planned.created
            ? 'nikoapi: linked the NikoAPI account balance query in cost-meter'
            : 'nikoapi: moved the owned account balance query to the current site')
        } catch { /* balance linking is optional; prices keep working without it */ }
        if (disposed || meter !== service || meterEpoch !== epoch) return costDescription()
      }
    }
    const routes = new Set(registration.routes)
    const cached = new Map(state.priceSnapshots.map(row => [pair(row.keyId, row.modelId), row]))
    const desired = new Set(), conflicts = [], unavailable = []
    for (const entry of routeEntries(entries)) {
      for (const model of entry.models) {
        const id = pair(entry.keyId, model.id), rate = cached.get(id)
        const label = `${entry.providerId}:${model.id}`
        if (!routes.has(entry.providerId) || !rate || !usablePrice(rate.price, Date.now())) { unavailable.push(label); continue }
        if (hasManualPrice(meterConfig, entry.providerId, model.id, state.costBinding)) { conflicts.push(label); continue }
        desired.add(id)
        const existing = slots.get(id)
        if (existing) { existing.rate = rate; continue }
        const slot = { active: true, rate, dispose: () => {} }
        try {
          const dispose = service.registerPriceCalculator({ provider: entry.providerId, model: model.id, calculate({ usage, atMs }) {
            if (!slot.active || disposed || meter !== service || meterEpoch !== epoch || !validSnapshot(slot.rate)
              || !describeRegistration().routes.includes(entry.providerId)) return null
            return calculatePrice(slot.rate.price, usage, atMs)
          } })
          if (typeof dispose !== 'function') throw new Error('calculator registration did not return a disposer')
          slot.dispose = dispose
          slots.set(id, slot)
        } catch {
          slot.active = false
          desired.delete(id)
          conflicts.push(label)
        }
      }
    }
    for (const id of [...slots.keys()]) if (!desired.has(id)) removeSlot(id)
    const count = slots.size
    const status = !state.confirmed.length ? 'waiting' : !count ? 'pending'
      : stale ? 'bound-stale' : conflicts.length || unavailable.length ? 'bound-partial' : 'bound'
    state.costBinding = { ...state.costBinding, enabled: true, registeredCount: count, conflicts, unavailable,
      boundAt: count ? new Date().toISOString() : state.costBinding.boundAt, lastStatus: status,
      lastMessage: [!state.confirmed.length ? 'select and confirm models to start automatic pricing' : '',
        conflicts.length ? `${conflicts.length} existing user price(s) or calculator owner(s) kept` : '',
        unavailable.length ? `${unavailable.length} model(s) await a valid route or exact rate` : '',
        stale ? 'refresh incomplete; unchanged Keys retain their last known rates' : ''].filter(Boolean).join('; ') }
    await save()
    return costDescription()
  }

  function trackedKeyRows() {
    const tracked = new Map([...state.keyDirectory.keys, ...state.selectedKeys].map(row => [row.id, row]))
    for (const id of [state.image.keyId, state.video.keyId, state.legacyKeyId]) {
      if (id !== null && !tracked.has(id)) tracked.set(id, { id })
    }
    for (const entry of [...state.image.catalogues, ...state.video.catalogues]) {
      if (entry.site === origin && !tracked.has(entry.keyId)) tracked.set(entry.keyId, { id: entry.keyId })
    }
    return tracked
  }
  async function reconcileKeyDirectory(directory, { requestedIds = [], allowDeletion = true } = {}) {
    const tracked = trackedKeyRows()
    const requested = new Set(requestedIds)
    for (const id of requested) if (Number.isSafeInteger(id) && id > 0 && !tracked.has(id)) tracked.set(id, { id })
    const fresh = new Map(directory.items.map(key => [key.id, key]))
    const deleted = new Set(directory.complete && allowDeletion ? [...tracked.keys()].filter(id => !fresh.has(id)) : [])
    // The numeric credential slots are shared across endpoints. A different site/account's
    // directory can update the active list, but cannot prove that an unrelated credential was deleted.
    const previouslyListed = new Set(state.keyDirectory.keys.map(key => key.id))
    const obsoleteCredentials = [...deleted].filter(id => previouslyListed.has(id) || requested.has(id)
      || state.keyDirectory.complete && state.selectedKeys.some(key => key.id === id && key.status === 'missing'))
    const unavailable = new Set(), changedIds = [], selected = []
    for (const key of state.selectedKeys) {
      const next = fresh.get(key.id)
      if (!next) {
        if (!directory.complete || !allowDeletion) selected.push(key)
        continue
      }
      if (next.status !== 'enabled') {
        unavailable.add(key.id)
        retainedDisabledCredentials.add(key.id)
        continue
      }
      const metadata = keyMetadata(next)
      selected.push(metadata)
      if (keyPriceIdentity(key) !== keyPriceIdentity(metadata)) changedIds.push(key.id)
    }
    const removedIds = [...deleted, ...unavailable]
    const previousRows = directory.complete ? [] : state.keyDirectory.keys.filter(key => !fresh.has(key.id))
    const retainedTaskKeys = new Set(state.video.tasks.filter(task => task.site !== origin).map(task => task.keyId))
    const store = credentials()
    for (const id of obsoleteCredentials) {
      if (!retainedTaskKeys.has(id)) {
        await store?.unset(keyRef(id))
        await store?.unset(videoKeyRef(id))
      }
      await store?.unset(imageKeyRef(id))
      await store?.unset(legacyImageKeyRef(id, origin))
      await store?.unset(legacyVideoKeyRef(id, origin))
      if (id === state.legacyKeyId) await store?.unset(API_KEY_ENV)
    }
    if (deleted.has(state.legacyKeyId)) state.legacyKeyId = null
    for (const name of ['image', 'video']) {
      const section = state[name]
      section.catalogues = section.catalogues.filter(row => row.site !== origin || !deleted.has(row.keyId))
      if (deleted.has(section.keyId)) {
        Object.assign(section, { keyId: null, model: '', models: [], catalogueKeyId: null, catalogueSite: origin, at: null })
      }
    }
    for (const id of deleted) {
      retainedDisabledCredentials.delete(id)
      imageCatalogues.clear(`${origin}|${id}`)
    }
    const retained = new Set(selected.map(key => key.id))
    state.selectedKeys = selected
    state.confirmed = state.confirmed.filter(row => retained.has(row.keyId))
    state.keyDirectory = { ...state.keyDirectory, keys: [...directory.items, ...previousRows],
      total: directory.complete ? directory.total : Math.max(directory.total, directory.items.length + previousRows.length),
      complete: directory.complete, at: new Date(directory.at).toISOString() }
    for (const id of [...removedIds, ...changedIds]) clearModelsCache(id)
    if (removedIds.length || changedIds.length) { bump(); prunePrices() }
    return { changedIds, removedKeys: removedIds.map(id => ({ id, name: tracked.get(id)?.name ?? `#${id}`,
      reason: deleted.has(id) ? 'deleted' : 'unavailable' })) }
  }
  async function persistKeyReconciliation({ changedIds, removedKeys }, { refresh = false } = {}) {
    await save()
    const obsoleteRoutes = hasObsoleteOwnedRoutes()
    if (obsoleteRoutes || changedIds.length && state.registration.routes.length) await writeRoutes(entriesFor())
    if (refresh && changedIds.length && state.confirmed.length) await previewModels({ refreshKeyIds: changedIds })
    else if (refresh || obsoleteRoutes || removedKeys.length || changedIds.length) await syncCosts()
  }
  async function listKeys({ force = false } = {}) {
    const [site, directory, auto, pricing] = await Promise.all([siteStatusFor(), keyDirectoryFor({ force }), autoGroupsFor({ force }),
      pricingFor().catch(() => ({ rows: [], groupRatio: {}, usableGroup: {}, autoGroups: [] }))])
    state.site = { version: site.version, currency: site.displayCurrency, quotaPerUnit: site.quotaPerUnit, usdExchangeRate: site.usdExchangeRate }
    const groups = normalizeGroups({ usableGroup: pricing.usableGroup, groupRatio: pricing.groupRatio })
    const allowDeletion = state.keyDirectory.at !== null
    const reconciliation = await reconcileKeyDirectory(directory, { allowDeletion })
    state.keyDirectory.autoGroups = auto.groups
    state.keyDirectory.autoGroupLimit = auto.maxCount
    state.keyDirectory.groups = groups
    state.keyDirectory.groupDescriptions = groups.some(group => group.desc !== '')
    state.lastSyncedAt = state.keyDirectory.at
    await persistKeyReconciliation(reconciliation, { refresh: true })
    return { site, ...state.keyDirectory, selectedKeys: state.selectedKeys, removedKeys: reconciliation.removedKeys }
  }
  async function connect({ managementToken, url }) {
    const nextOrigin = url === undefined ? origin : normalizeSiteOrigin(url)
    if (nextOrigin !== origin) throw fail('bad_input', '管理令牌仅可用于管理站点，请在 API 线路中切换调用地址')
    const supplied = typeof managementToken === 'string' ? managementToken.trim() : ''
    let token = supplied
    if (!token) {
      try { token = await requirePat() }
      catch (error) { if (error?.code === 'pat_missing') throw fail('bad_input', 'enter a management token or save one before changing sites'); throw error }
    }
    const probe = createNikoClient({ baseUrl: nextOrigin })
    await probe.listKeys(token, { size: 1 })
    if (supplied) {
      const store = credentials()
      const current = await store.resolve(PAT_REF)
      await store.set(PAT_REF, token)
      clearPricingCache(); clearKeyDirectoryCache(); clearModelsCache()
      if (current?.value !== token) {
        state.keyDirectory = emptyState().keyDirectory
        state.lastSyncedAt = null
        retainedDisabledCredentials.clear()
        await save()
      }
    }
    bump()
    return listKeys({ force: true })
  }
  async function selectKeys({ keys }) {
    if (!Array.isArray(keys) || keys.some(key => !Number.isSafeInteger(key?.id) || key.id <= 0)) throw fail('bad_input', 'invalid Key selection')
    const ids = [...new Set(keys.map(key => key.id))], store = credentials()
    if (!ids.length) {
      clearCalculators()
      if (state.registration.routes.length) await writeRoutes([])
      const previous = state.selectedKeys
      state.selectedKeys = []; state.confirmed = []; state.priceSnapshots = []; state.legacyKeyId = null
      state.image = { ...state.image, keyId: null }
      imageCatalogues.clear()
      bump()
      await syncCosts()
      return { ...(await describe()), failed: [] }
    }
    const pat = await requirePat()
    const tracked = trackedKeyRows()
    const configuredIds = new Set()
    for (const id of ids) {
      const credential = await store.describe(keyRef(id)).catch(() => ({ configured: false }))
      if (credential.configured === true) configuredIds.add(id)
    }
    let directory, known
    const validateDirectory = snapshot => {
      directory = snapshot
      known = new Map(snapshot.items.map(key => [key.id, key]))
      if (!snapshot.complete && ids.some(id => !known.has(id))) {
        throw fail('upstream', 'the Key directory is incomplete; refresh it before changing this selection')
      }
    }
    // Reuse a fresh directory, but pace any necessary network requests before committing state.
    const recovery = keyRecoveryBudget()
    validateDirectory(await keyDirectoryFor({ pat, requiredIds: ids, recovery }))
    const readyIds = new Set(), staged = new Map(), failed = []
    let refreshedAfterNotFound = false
    for (const id of ids) {
      if (known.get(id)?.status !== 'enabled') continue
      try {
        if (!configuredIds.has(id)) {
          const legacy = state.legacyKeyId === id ? await store.resolve(API_KEY_ENV) : null
          staged.set(id, legacy?.value || await readKeySecret(pat, id, origin, recovery))
        }
        readyIds.add(id)
      } catch (error) {
        const failure = safeFailure(error)
        if (['rate_limited', 'network', 'timeout', 'disposed'].includes(failure.code)) throw failure
        if (error instanceof HttpError && error.status === 404 && !refreshedAfterNotFound) {
          refreshedAfterNotFound = true
          validateDirectory(await keyDirectoryFor({ pat, force: true, recovery }))
          if (known.get(id)?.status !== 'enabled') continue
        }
        failed.push({ id, message: failure.message })
      }
    }
    const failedKeys = ids.filter(id => known.get(id)?.status === 'enabled' && !readyIds.has(id))
    if (failedKeys.length) {
      const details = failedKeys.map(id => `${known.get(id).name}: ${failed.find(row => row.id === id)?.message ?? 'availability changed; refresh and retry'}`)
      throw fail('key_missing', `could not securely read the requested Keys (${details.join('; ')})`)
    }
    const reconciliation = await reconcileKeyDirectory(directory, { requestedIds: ids, allowDeletion: true })
    const removedKeys = new Map(reconciliation.removedKeys.map(row => [row.id, row]))
    await persistKeyReconciliation(reconciliation)
    const previous = new Map(state.selectedKeys.map(key => [key.id, key]))
    const selected = []
    for (const id of ids) {
      const key = known.get(id)
      if (key?.status !== 'enabled') {
        if (!removedKeys.has(id)) removedKeys.set(id, { id, name: key?.name ?? tracked.get(id)?.name ?? `#${id}`,
          reason: key ? 'unavailable' : 'deleted' })
        continue
      }
      if (staged.has(id)) await store.set(keyRef(id), staged.get(id))
      retainedDisabledCredentials.delete(id)
      selected.push(keyMetadata(key))
    }
    const selectedById = new Map(selected.map(key => [key.id, key]))
    state.selectedKeys = selected
    state.confirmed = state.confirmed.filter(row => selectedById.has(row.keyId))
    state.legacyKeyId = null
    bump(); prunePrices(); imageCatalogues.clear()
    for (const [id, key] of previous) {
      const next = selectedById.get(id)
      if (staged.has(id) || (next && keyPriceIdentity(key) !== keyPriceIdentity(next))) clearModelsCache(id)
    }
    if (state.registration.routes.length || state.confirmed.length) await writeRoutes(entriesFor())
    await save()
    await syncCosts()
    return { ...(await describe()), failed, removedKeys: [...removedKeys.values()] }
  }
  async function setGroup({ keyId, group, autoGroups, crossGroupRetry }) {
    if (!Number.isSafeInteger(keyId) || keyId <= 0 || typeof group !== 'string' || !group.trim()) throw fail('bad_input', 'invalid Key or group')
    const pat = await requirePat()
    const source = (await keyDirectoryFor()).items.find(key => key.id === keyId)
    if (!source) throw fail('bad_input', 'Key is no longer available')
    const nextGroup = group.trim()
    try {
      const updateResult = await niko().updateGroup(pat, keyId, { group: nextGroup,
        autoGroups: Array.isArray(autoGroups) ? autoGroups.filter(value => typeof value === 'string') : source.autoGroups,
        crossGroupRetry: typeof crossGroupRetry === 'boolean' ? crossGroupRetry : source.crossGroupRetry })
      const updated = updateResult?.id === keyId && updateResult.group === nextGroup
        ? updateResult : (await niko().allKeys(pat)).items.find(key => key.id === keyId)
      if (!updated || updated.group !== nextGroup) throw fail('upstream', 'updated Key metadata was not confirmed; refresh the list')
      const selectedKey = state.selectedKeys.some(key => key.id === keyId)
      const refreshPreview = selectedKey && (preview !== null || state.confirmed.some(row => row.keyId === keyId))
      const refreshRoutes = state.confirmed.some(row => row.keyId === keyId)
      // Changing pricing identity invalidates only this Key's rates; its explicit model choices remain.
      state.priceSnapshots = state.priceSnapshots.filter(row => row.keyId !== keyId)
      prunePrices()
      state.selectedKeys = state.selectedKeys.map(key => key.id === keyId ? keyMetadata(updated) : key)
      state.keyDirectory.keys = state.keyDirectory.keys.map(key => key.id === keyId ? directoryKeyMetadata(updated) : key)
      clearKeyDirectoryCache(); clearModelsCache(keyId)
      if (refreshRoutes && state.registration.routes.length) await writeRoutes(entriesFor())
      if (state.video.keyId === keyId) {
        state.video.catalogues = state.video.catalogues.map(row => row.site === origin && row.keyId === keyId
          ? { ...row, models: row.models.map(({ priceLabel, priceDetail, ...model }) => model) } : row)
      }
      bump(); await save()
      if (refreshPreview) {
        // Keep the group selector responsive; rebuild the affected preview/prices after the
        // authoritative group write, without making the UI wait on model and usage endpoints.
        void enqueue(() => previewModels({ refreshKeyIds: [keyId] })).catch(error => {
          const failure = safeFailure(error)
          ctx.logger?.warn?.(formatFailureDiagnostic('groupPreview', error, failure.code))
        })
      }
      return { key: directoryKeyMetadata(updated), selectedKeys: state.selectedKeys, previewRefreshPending: refreshPreview }
    } catch (error) {
      const refreshed = (await niko().allKeys(pat).catch(() => ({ items: [] }))).items.find(key => key.id === keyId)
      if (refreshed) {
        clearKeyDirectoryCache(); clearModelsCache(keyId)
        state.selectedKeys = state.selectedKeys.map(key => key.id === keyId ? keyMetadata(refreshed) : key)
        state.keyDirectory.keys = state.keyDirectory.keys.map(key => key.id === keyId ? directoryKeyMetadata(refreshed) : key)
        if (state.registration.routes.length) await writeRoutes(entriesFor())
        bump(); await save(); await syncCosts({ stale: true })
      }
      throw error
    }
  }

  async function previewModels({ force = false, refreshKeyIds = [], modelsOnly = false } = {}) {
    if (!force && preview) return preview
    const cachedSite = siteStatusCache.get(origin)?.status
    const freshSite = modelsOnly ? cachedSite ?? {
      version: state.site?.version ?? '', displayCurrency: state.site?.currency || 'USD',
      quotaPerUnit: state.site?.quotaPerUnit ?? 500_000, usdExchangeRate: state.site?.usdExchangeRate ?? 1,
    } : await siteStatusFor({ force })
    state.site = { version: freshSite.version, currency: freshSite.displayCurrency, quotaPerUnit: freshSite.quotaPerUnit, usdExchangeRate: freshSite.usdExchangeRate }
    const table = modelsOnly ? pricingCache.get(`${origin}|identity`) ?? pricingCache.get(`${origin}|pat`) ?? null
      : await pricingFor({ force }, 'identity').catch(() => null)
    const refreshSet = new Set(Array.isArray(refreshKeyIds) ? refreshKeyIds.filter(Number.isSafeInteger) : [])
    const recovery = modelsOnly ? keyRecoveryBudget() : undefined
    const currency = state.site?.currency || 'USD'
    const keys = await Promise.all(state.selectedKeys.map(async key => {
      const entry = { id: key.id, name: key.name, group: key.group, usage: null, models: [], error: '', modelsLoaded: false, priceTableLoaded: table !== null }
      try {
        if (key.status !== 'enabled') throw fail('key_missing', `Key #${key.id} is not enabled; refresh the Key list`)
        const credential = await requireKey(key.id)
        const cached = await modelPreviewFor(key.id, credential, { force: force || refreshSet.has(key.id), modelsOnly, recovery })
        const { usage, models } = cached
        entry.usage = usage; entry.modelsLoaded = true
        const autoGroups = Array.isArray(key.autoGroups) && key.autoGroups.length ? key.autoGroups : (Array.isArray(table?.autoGroups) ? table.autoGroups : [])
        const candidates = key.group === 'auto' ? autoGroups : key.group ? [key.group] : []
        const prices = table === null ? new Map() : normalizePricing(table.rows, { groupRatio: table.groupRatio,
          quotaPerUnit: state.site?.quotaPerUnit ?? 500_000, usdExchangeRate: state.site?.usdExchangeRate ?? 1, currency,
          candidateGroups: candidates, reference: key.group === 'auto', unknownGroup: !key.group || (key.group === 'auto' && !candidates.length) })
        entry.models = [...new Map(models.map(model => [model.id, model])).values()].map(model => {
          const prior = state.confirmed.find(row => row.keyId === key.id && row.modelId === model.id)
          const pricingRows = table?.rows?.filter(row => row?.model_name === model.id) ?? []
          const pricingEndpoints = [...new Set(pricingRows.flatMap(row => Array.isArray(row?.supported_endpoint_types) ? row.supported_endpoint_types : []))]
          const supportedEndpoints = model.supportedEndpoints ?? (pricingEndpoints.length ? pricingEndpoints : null)
          return { modelId: model.id, name: model.name, supportedEndpoints,
            ...modelCapabilities({ input: model.inputModalities, reasoningEfforts: model.reasoningEfforts }),
            // Preserve whether the upstream API explicitly declared a reasoning-efforts policy.
            // null means "not declared"; false means "declared as unsupported". Both differ from
            // an object with levels. buildProviderRoute uses this to default anthropic-messages
            // routes to false only when the server never declared a policy.
            reasoningEffortsDeclared: model.reasoningEfforts !== null && model.reasoningEfforts !== undefined,
            price: prices.get(model.id) ?? { kind: 'unknown', currency, note: table === null ? 'price table unavailable for this Key' : 'no exact applicable price' },
            confirmed: Boolean(prior) }
        }).filter(isLlmModel)
      } catch (error) { entry.error = safeFailure(error).message }
      return entry
    }))
    if (disposed) throw fail('disposed', 'plugin is no longer active')

    const knownGroups = [...new Set([
      ...Object.keys(table?.groupRatio ?? {}),
      ...keys.flatMap(entry => [entry.group, ...(state.selectedKeys.find(key => key.id === entry.id)?.autoGroups ?? [])]),
    ].filter(group => typeof group === 'string' && group && group !== 'auto'))]
    const modelProtocolRows = keys.flatMap(entry => {
      const key = state.selectedKeys.find(row => row.id === entry.id)
      if (!key || key.group === 'auto') return []
      return entry.models.map(model => ({ group: key.group, supportedEndpoints: model.supportedEndpoints }))
    })
    const protocolGroups = groupProtocolMap([...(table?.rows ?? []), ...modelProtocolRows], knownGroups)
    const groupsFor = key => key.group === 'auto'
      ? (Array.isArray(key.autoGroups) && key.autoGroups.length ? key.autoGroups : table?.autoGroups ?? [])
      : [key.group]
    const groupSetKnown = key => {
      const groups = groupsFor(key).filter(group => typeof group === 'string' && group && group !== 'auto')
      return groups.length > 0 && groups.every(group => protocolGroups.has(group) && protocolGroups.get(group).length > 0)
    }
    const identityFor = key => protocolIdentityFor(key)
    for (const entry of keys) {
      const key = state.selectedKeys.find(row => row.id === entry.id)
      if (!key) continue
      entry.protocolGroups = Object.fromEntries([...protocolGroups].map(([group, values]) => [group, values]))
      for (const model of entry.models) {
        const prior = state.confirmed.find(row => row.keyId === key.id && row.modelId === model.modelId)
        const sameIdentity = prior?.protocolIdentity === identityFor(key)
        if (!Array.isArray(model.supportedEndpoints) && sameIdentity) model.supportedEndpoints = prior.supportedEndpoints
        const known = groupSetKnown(key) && isLlmModel(model)
        const reusable = sameIdentity ? normalizeProtocols(prior.protocols) : []
        const routingKey = key.group === 'auto' ? { ...key, autoGroups: groupsFor(key) } : key
        model.protocols = known ? modelProtocols(model, routingKey, protocolGroups) : reusable.length ? reusable : ['openai-completions']
        model.protocolIdentity = identityFor(key)
      }
    }
    const confirmedProtocolSignature = rows => JSON.stringify(rows.map(row => [row.keyId, row.modelId, normalizeProtocols(row.protocols), row.protocolIdentity]))
    const previousConfirmed = confirmedProtocolSignature(state.confirmed)
    const discovered = new Map(keys.flatMap(key => key.models.map(model => [pair(key.id, model.modelId), model])))
    state.confirmed = state.confirmed.map(row => {
      const model = discovered.get(pair(row.keyId, row.modelId))
      if (!model) return row
      return { ...row, name: model.name, supportedEndpoints: model.supportedEndpoints ?? [], protocols: normalizeProtocols(model.protocols),
        protocolIdentity: model.protocolIdentity }
    })
    state.protocolGroups = Object.fromEntries([...protocolGroups].map(([group, values]) => [group, normalizeProtocols(values)]))
    const protocolChanged = previousConfirmed !== confirmedProtocolSignature(state.confirmed)
    if (protocolChanged && state.registration.routes.length) await writeRoutes(entriesFor())
    const snapshot = { keys, groups: normalizeGroups({ usableGroup: table?.usableGroup, groupRatio: table?.groupRatio }), confirmed: state.confirmed, site: state.site, at: new Date().toISOString() }
    cachePrices(snapshot)
    await syncCosts({ stale: table === null || keys.some(key => !key.modelsLoaded) })
    if (!modelsOnly) preview = snapshot
    return { ...snapshot, cost: costDescription() }
  }
  async function registerModels() {
    if (!state.confirmed.length) throw fail('models_none', 'confirm at least one model first')
    await writeRoutes(entriesFor())
    await syncCosts()
    return describeRegistration()
  }
  async function unregisterModels() {
    clearCalculators()
    await writeRoutes([])
    state.confirmed = []; state.priceSnapshots = []
    bump()
    await syncCosts()
    return describeRegistration()
  }
  async function confirmModels({ selections }) {
    if (!Array.isArray(selections) || selections.some(row => !Number.isSafeInteger(row?.keyId) || !Array.isArray(row.modelIds) || row.modelIds.some(id => typeof id !== 'string' || !id))) throw fail('bad_input', 'invalid model selection')
    const snapshot = await previewModels()
    const errored = snapshot.keys.find(key => key.error)
    if (errored) throw fail('model_preview_failed', `model preview failed for Key #${errored.id}; refresh it before changing registered models`)
    const known = new Map(snapshot.keys.flatMap(key => key.models.map(model => [pair(key.id, model.modelId), model]))), rows = new Map()
    for (const entry of selections) {
      if (!state.selectedKeys.some(key => key.id === entry.keyId)) throw fail('bad_input', 'selection includes a Key that is not active')
      for (const modelId of entry.modelIds) {
        const model = known.get(pair(entry.keyId, modelId))
        if (!model) throw fail('bad_input', 'a selected model is not in this Key preview; refresh the preview')
        const key = state.selectedKeys.find(item => item.id === entry.keyId)
        rows.set(pair(entry.keyId, modelId), { keyId: entry.keyId, modelId, name: model.name,
          supportedEndpoints: Array.isArray(model.supportedEndpoints) ? model.supportedEndpoints : [],
          protocols: normalizeProtocols(model.protocols).length ? normalizeProtocols(model.protocols) : ['openai-completions'],
          protocolIdentity: typeof model.protocolIdentity === 'string' ? model.protocolIdentity : protocolIdentityFor(key),
          reasoningEffortsDeclared: model.reasoningEffortsDeclared === true,
          ...modelCapabilities(model) })
      }
    }
    state.confirmed = [...rows.values()]
    prunePrices()
    await save()
    try { await writeRoutes(entriesFor()) }
    catch (error) { const failure = safeFailure(error); state.registration.lastStatus = 'error'; state.registration.lastMessage = failure.message; await save() }
    preview = { ...snapshot, confirmed: state.confirmed }
    cachePrices(preview)
    await syncCosts({ stale: snapshot.keys.some(key => !key.priceTableLoaded) })
    return { confirmed: state.confirmed, registration: describeRegistration(), cost: costDescription() }
  }
  /** Kept as a compatible endpoint name; only the interval is saved, no opt-in gate. */
  async function saveCostBinding({ refreshMinutes }) {
    if (refreshMinutes !== undefined && (!Number.isFinite(refreshMinutes) || refreshMinutes < 1 || refreshMinutes > 1440)) throw fail('bad_input', 'refresh interval must be between 1 and 1440 minutes')
    if (refreshMinutes !== undefined) state.costBinding.refreshMinutes = Math.round(refreshMinutes)
    await syncCosts()
    return { cost: costDescription() }
  }
  async function refresh() {
    const snapshot = await previewModels({ force: true })
    return { ...snapshot, cost: costDescription() }
  }
  async function disconnect() {
    clearCalculators()
    await writeRoutes([])
    const store = credentials()
    if (Number.isSafeInteger(state.image?.keyId) && state.image.keyId > 0) await store.unset(imageKeyRef(state.image.keyId, origin))
    if (Number.isSafeInteger(state.video?.keyId) && state.video.keyId > 0) await store.unset(videoKeyRef(state.video.keyId, origin))
    for (const key of state.selectedKeys) await store.unset(keyRef(key.id))
    await store.unset(API_KEY_ENV); await store.unset(patRefFor(origin))
    clearPricingCache(); clearKeyDirectoryCache(); clearSiteStatusCache(); clearModelsCache()
    state = emptyState(); bump()
    await save()
    return describe()
  }

  async function monitorVideoTasks() {
    const now = Date.now()
    const task = state.video.tasks.find(row => {
      const due = !row.nextPollAt || !Number.isFinite(Date.parse(row.nextPollAt)) || Date.parse(row.nextPollAt) <= now
      const start = Date.parse(row.submittedAt ?? row.createdAt)
      const deadline = Number.isFinite(Date.parse(row.expiresAt)) ? Date.parse(row.expiresAt) : Number.isFinite(start) ? start + UNKNOWN_TASK_MAX_AGE_MS : now
      const withinUnknownWindow = row.status !== 'unknown' || now <= deadline
      return Boolean(row.upstreamId && due && withinUnknownWindow && (['queued', 'in_progress', 'unknown'].includes(row.status) || row.status === 'completed' && !row.localPath))
    })
    if (!task) return false
    try {
      if (task.status !== 'completed') await updateVideoStatus({ id: task.id })
      const fresh = state.video.tasks.find(row => row.id === task.id)
      if (fresh?.status === 'completed' && !fresh.localPath) await downloadVideo({ id: fresh.id })
      return true
    } catch (error) {
      const fresh = state.video.tasks.find(row => row.id === task.id)
      if (fresh) {
        fresh.monitorAttempts = Math.min(20, (fresh.monitorAttempts ?? 0) + 1)
        const delay = Math.min(15 * 60_000, 15_000 * (2 ** Math.min(fresh.monitorAttempts, 6)))
        fresh.nextPollAt = new Date(Date.now() + delay).toISOString()
        fresh.updatedAt = new Date().toISOString()
        fresh.error = typeof error?.message === 'string' ? error.message.slice(0, 300) : 'automatic task check/download failed'
        await save()
      }
      return false
    }
  }
  function enqueue(work) {
    const result = queue.then(async () => {
      await ready
      if (loadError) throw fail('state_unavailable', loadError.message)
      if (disposed) throw fail('disposed', 'plugin is no longer active')
      return work()
    })
    queue = result.catch(() => {})
    return result
  }
  function scheduleCostSync(refreshIfStale = false) {
    if (disposed) return
    startupRefresh ||= refreshIfStale
    syncRequested = true
    if (syncScheduled) return
    syncScheduled = true
    void enqueue(async () => {
      do {
        syncRequested = false
        const shouldRefresh = startupRefresh
        startupRefresh = false
        await syncCosts()
        const snapshots = new Map(state.priceSnapshots.map(row => [pair(row.keyId, row.modelId), row]))
        const stale = state.confirmed.some(row => {
          const at = Date.parse(snapshots.get(pair(row.keyId, row.modelId))?.at)
          return !Number.isFinite(at) || Date.now() - at >= state.costBinding.refreshMinutes * 60_000
        })
        if (!disposed && shouldRefresh && meter && state.confirmed.length && stale) {
          try { await previewModels({ force: true }) }
          catch { await syncCosts({ stale: true }) }
        }
      } while (!disposed && syncRequested)
    }).catch(() => {}).finally(() => {
      syncScheduled = false
      if (!disposed && syncRequested) scheduleCostSync()
    })
  }
  const portal = createPortal({site:()=>origin, requirePat, fail})
  const accountIdentity = async () => createHash('sha256').update(origin+'\n'+await requirePat()).digest('hex')
  const root=dirname(statePath())
  // Optional machine-local configuration, not bundled or supplied by the browser.
  let historyOptions={}
  try {
    const settingsFile=new URL('./history.local.json',import.meta.url)
    const local=JSON.parse(readNikoHistoryOptions(settingsFile,'utf8'))
    if (local && typeof local==='object') historyOptions=local
  } catch (err) {
    if (err?.code!=='ENOENT') ctx.logger?.warn?.('nikoapi: local public history settings unavailable')
  }
  const publicHistory=createHistoryReader({root,site:origin,
    primaryOrigin:process.env.NIKOAPI_HISTORY_ORIGIN ?? historyOptions.primaryOrigin,
    proxyFetch:publicProxyFetch(process.env.NIKOAPI_HISTORY_PROXY ?? historyOptions.proxy)})
  const inbox=createInbox({root,site:origin,identity:accountIdentity,
    selection:()=>({keys:state.selectedKeys,confirmed:state.confirmed}),siteStatus:siteStatusFor,
    privatePrices:input=>portal.personalChanges(input),history:()=>publicHistory({refresh:true})})
  const remoteFields = input => ({...input, expiresAt:input.expiresAt>0?input.expiresAt*1000:null})
  const keyDrafts = createKeyDrafts({
    directory:()=>keyDirectoryFor({force:true}), pricing:pricingFor, autoGroups:autoGroupsFor,
    selection:()=>JSON.stringify([state.selectedKeys,state.confirmed,state.image.keyId,state.video.keyId]),
    account:accountIdentity,
    portal:{createKey:input=>portal.createKey(remoteFields(input)),editKey:input=>portal.editKey(remoteFields(input)),deleteKey:input=>portal.deleteKey(input)},
    invalidate:()=>{clearKeyDirectoryCache();clearPricingCache();clearModelsCache();videoQuotes.clear();bump()},
    commit:async (keys,mutated)=>{
      const previouslySelected=new Set(state.selectedKeys.map(k=>k.id))
      await listKeys({force:mutated})
      await selectKeys({keys})
      for (const section of [state.image,state.video]) {
        if (previouslySelected.has(section.keyId) && !keys.some(k=>k.id===section.keyId)) {
          Object.assign(section,{keyId:null,model:'',models:[],at:null})
        }
      }
      await save()
      return describe()
    }
  })
  const operations = { describe, connect, disconnect, listKeys, selectKeys, setGroup, previewModels, confirmModels, registerModels, unregisterModels, saveCostBinding, refresh,
    ...keyDrafts,
    notificationStatus:inbox.notificationStatus,notifications:inbox.notifications,markRead:inbox.markRead,
    savePreferences:inbox.savePreferences,
    priceHistory:async ({refresh,cacheOnly,summaryOnly})=>{
      const {data,error,lastSuccessAt,source,events}=await publicHistory({refresh:refresh===true,cacheOnly:cacheOnly===true})
      if (summaryOnly===true) {
        if (!data) return {available:false,error}
        const models=new Set(data.groups.groups.flatMap(g=>g.models))
        const quoted=new Set(data.prices.series.filter(s=>s.model && s.points.at(-1)?.base!=null && models.has(s.model)).map(s=>s.model))
        return {available:true,error,generatedAt:data.metadata.generatedAt,models:models.size,quoted:quoted.size,
          publicChanges:events.slice(-3).reverse()}
      }
      return {data,error,lastSuccessAt,source}
    },
    keyDetail: async ({id})=>{const row=await portal.keyDetail({id});return {...row,expiresAt:row.expiresAt>0?Math.floor(row.expiresAt/1000):-1}},
    overview:()=>portal.overview(), channels:()=>portal.channels(), channelDetail:({id})=>portal.channelDetail({id}), market:()=>portal.market(),
    modelPerformance:({model,hours})=>portal.modelPerformance({model,hours}),
    imageConfig: describeImage, imageSave: saveImageConfig, imageModels: imageCatalogueFor,
    getLines, saveLines, pingLine: ({ url }) => measureLine(address(url)),
    videoConfig: describeVideo, videoSave: configureVideoKey, videoModelSave: saveVideoConfig,
    videoModels: videoCatalogueFor, videoEstimate: estimateVideo, videoSubmit: submitVideo, videoStatus: updateVideoStatus, videoDownload: downloadVideo, videoClearCompleted: clearCompletedVideoTasks }
  function dispatch(method, params) {
    if (typeof method !== 'string' || !Object.hasOwn(operations, method)) return Promise.reject(fail('unknown_method', 'unknown NikoAPI operation'))
    if (params !== undefined && (params === null || typeof params !== 'object' || Array.isArray(params))) return Promise.reject(fail('bad_input', 'operation parameters must be an object'))
    // Local reads do not wait behind an unrelated remote refresh.
    if (method === 'describe') return ready.then(() => {
      if (loadError) throw fail('state_unavailable', loadError.message)
      if (disposed) throw fail('disposed', 'plugin is no longer active')
      return describe()
    })
    return enqueue(() => operations[method](params ?? {}))
  }
  // A video catalogue cached by an older build may still carry "价格未知" rows or legacy labels.
  // Re-price it once in the background (price table only, never the paid generation endpoint) so
  // opening Settings shows the current prices without a plugin restart or a manual refresh.
  // Queue it synchronously so a slow startup cost sync cannot delay this local-only repair.
  void enqueue(() => {
    const keyId = state.video?.keyId
    if (!Number.isSafeInteger(keyId) || keyId <= 0) return
    const cached = catalogueEntry('video', keyId)
    if (!cached || !Array.isArray(cached.models)) return
    if (!cached.models.some(videoPriceNeedsRefresh)) return
    return videoCatalogueFor()
  }).catch(() => {})
  const executeImageTool = async (args, exec) => {
    const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : ''
    if (!prompt) throw new Error('a prompt is required')
    if (exec?.signal?.aborted) throw new Error('the image request was cancelled')
    const { secret } = await requireImageKey()
    const catalogue = await imageCatalogueFor()
    const model = pickImageModel(catalogue.rows, typeof args?.model === 'string' && args.model.trim() ? args.model.trim() : state.image.model)
    if (!model) throw new Error('this image key exposes no image model; refresh the image model list in settings')
    const size = normalizeSize(args?.size)
    const dir = typeof args?.dir === 'string' && args.dir.trim() ? args.dir.trim() : state.image.dir
    if (!dir) throw new Error('no output directory: set a default in NikoAPI settings, or pass dir')
    const client = imageClient()
    let images
    if (typeof args?.referenceImage === 'string' && args.referenceImage.trim()) {
      const path = resolve(args.referenceImage.trim())
      let buffer
      try { buffer = await readFile(path) } catch { throw new Error(`the reference image could not be read: ${path}`) }
      images = await client.edit({ key: secret, model, prompt, size, image: buffer, filename: basename(path) })
    } else images = await client.generate({ key: secret, model, prompt, size })
    const buffers = []
    for (const image of images) {
      if (exec?.signal?.aborted) throw new Error('the image request was cancelled')
      buffers.push(image.base64 ? decodeImage(image) : await downloadImage(image.url, { origin: target('image') }))
    }
    const files = await saveImages(buffers, { dir: join(dir, '图片'), baseDir: exec?.cwd ?? process.cwd() })
    const price = quotedPerCall(catalogue.rows, model)
    return { content: [{ type: 'text', text: JSON.stringify({ model, price: price === null ? '按量' : `¥${price}`, files }) }] }
  }
  ctx.inject(['tools'], scoped => {
    scoped.effect(() => {
      if (disposed) return
      const installation = installImageTool({
        loadDefineTool: async () => defineTool,
        createDefinition: defineTool => createImageToolDefinition(defineTool, executeImageTool),
        register: definition => scoped.tools.register(definition),
        isActive: () => !disposed,
        onFailure: (stage, error) => ctx.logger?.warn?.(imageToolFailureDiagnostic(stage, error)),
        onRegistered: () => ctx.logger?.info?.('nikoapi: the image tool is registered'),
      })
      const videos = installVideoTools({
        loadDefineTool: async () => defineTool,
        createDefinitions: defineTool => createVideoToolDefinitions(defineTool, { estimate: args => enqueue(() => estimateVideo(args)), submit: (args, exec) => enqueue(() => submitVideo(args, exec)), status: args => enqueue(() => updateVideoStatus(args)), download: (args, exec) => enqueue(() => downloadVideo(args, exec)) }),
        register: definition => scoped.tools.register(definition),
        isActive: () => !disposed,
        onFailure: error => ctx.logger?.warn?.(`nikoapi: video tool setup failed (${error?.name === 'TypeError' ? 'TypeError' : 'Error'})`),
        onRegistered: () => ctx.logger?.info?.('nikoapi: video tools are registered'),
      })
      return () => { installation.dispose(); videos.dispose() }
    }, 'nikoapi: image and video tools')
  })
  ctx.inject(['webServer'], web => {
    web.effect(() => web.webServer.register({ kind: 'prefix', path: '/nikoapi/api', handler: async (req, res) => {
      if (!isTrustedRequest(req, ctx.get('webStartup')?.trustedHosts ?? [])) return sendJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } })
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); res.end(); return }
      if (!String(headerOf(req.headers, 'content-type') ?? '').toLowerCase().startsWith('application/json')) return sendJson(res, 400, { ok: false, error: { code: 'bad_body', message: 'JSON content-type required' } })
      let parsed
      try { parsed = await readJsonBody(req, MAX_VIDEO_BODY_BYTES) } catch { return sendJson(res, 400, { ok: false, error: { code: 'bad_body', message: 'request must be valid JSON within the size limit' } }) }
      const payload = parsed.value
      if (payload?.method !== 'videoSubmit' && parsed.bytes > MAX_BODY_BYTES) return sendJson(res, 413, { ok: false, error: { code: 'too_large', message: 'request exceeds 256 KiB' } })
      try { sendJson(res, 200, { ok: true, data: await dispatch(payload?.method, payload?.params) }) }
      catch (error) {
        const failure = safeFailure(error)
        const operation = typeof payload?.method === 'string' && Object.hasOwn(operations, payload.method) ? payload.method : 'unknown'
        const diagnostic = failureDiagnosticFields(operation, error, failure.code)
        ctx.logger?.warn?.(formatFailureDiagnostic(operation, error, failure.code))
        sendJson(res, ['unknown_method', 'bad_input'].includes(failure.code) ? 400 : 200, { ok: false, error: {
          code: failure.code, message: failure.message, scope: failure.scope,
          ...(Number.isSafeInteger(failure.retryAfterSeconds) && failure.retryAfterSeconds > 0 ? { retryAfterSeconds: failure.retryAfterSeconds } : {}),
          ...(Number.isSafeInteger(failure.keyId) && failure.keyId > 0 ? { keyId: failure.keyId } : {}),
          diagnostic: { method: diagnostic.operation, errorType: diagnostic.errorName, errorCode: diagnostic.errorCode },
        } })
      }
    } }), 'nikoapi: web api')
  })
  ctx.inject(['costMeter'], linked => {
    linked.effect(() => {
      const service = linked.get('costMeter')
      if (typeof service?.registerPriceCalculator !== 'function' || typeof service?.getLocalState !== 'function') return
      clearCalculators()
      meter = service; meterConfig = null; meterEpoch++
      scheduleCostSync(true)
      return () => {
        if (meter !== service) return
        meterEpoch++; meter = null; meterConfig = null
        clearCalculators()
        state.costBinding.lastStatus = 'waiting'
        state.costBinding.lastMessage = 'waiting for cost-meter 1.9.78 or later'
      }
    }, 'nikoapi: official price calculators')
  })
  ctx.on?.('settings/document-updated', (ns, revision) => {
    if (ownRouteRevision?.ns === ns && ownRouteRevision.revision === revision) { ownRouteRevision = null; return }
    if (ns === providerNamespace()) scheduleCostSync()
  })
  ctx.effect(() => {
    let lastTimer = Date.now(), timerPending = false, videoPending = false
    let alertsPending=false
    const checkAlerts=startup=>{
      if (disposed || alertsPending) return
      alertsPending=true
      void enqueue(()=>inbox.check({startup})).catch(()=>ctx.logger?.warn?.('nikoapi: notification check unavailable'))
        .finally(()=>{alertsPending=false})
    }
    const launch=origin===DEFAULT_BASE_URL ? setTimeout(()=>checkAlerts(true),2000) : null
    const alerts=setInterval(()=>checkAlerts(false),30*60_000)
    launch?.unref?.();alerts.unref?.()
    const timer = setInterval(() => {
      if (!disposed && !videoPending) {
        videoPending = true
        void enqueue(() => monitorVideoTasks()).catch(() => {}).finally(() => { videoPending = false })
      }
      if (disposed || timerPending || !meter || !state.confirmed.length || Date.now() - lastTimer < state.costBinding.refreshMinutes * 60_000) return
      timerPending = true; lastTimer = Date.now()
      void dispatch('refresh').catch(() => enqueue(() => syncCosts({ stale: true })).catch(() => {})).finally(() => { timerPending = false })
    }, 15_000)
    timer.unref?.()
    return () => { disposed = true; clearInterval(timer); clearInterval(alerts);clearTimeout(launch);meterEpoch++; clearCalculators(); meter = null; meterConfig = null }
  }, 'nikoapi: refresh timer')
}

function headerOf(headers, name) { const value = headers?.[name]; return Array.isArray(value) ? value[0] : typeof value === 'string' ? value : undefined }
function loopback(host) { return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host.toLowerCase()) }
export function isTrustedRequest(req, trustedHosts = []) {
  const host = headerOf(req.headers, 'host')
  if (!host || /[\s\/@?#]/.test(host)) return false
  try {
    const expected = new URL(`${req.socket?.encrypted ? 'https:' : 'http:'}//${host}`)
    const trusted = Array.isArray(trustedHosts) && trustedHosts.some(value => typeof value === 'string' && value.toLowerCase() === expected.host.toLowerCase())
    if (!loopback(expected.hostname) && !trusted) return false
    if (headerOf(req.headers, 'sec-fetch-site') === 'cross-site') return false
    const raw = headerOf(req.headers, 'origin')
    if (!raw) return !headerOf(req.headers, 'sec-fetch-site')
    const requestOrigin = new URL(raw)
    return requestOrigin.origin === expected.origin && requestOrigin.href === `${requestOrigin.origin}/` && !requestOrigin.username && !requestOrigin.password
  } catch { return false }
}
function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}
async function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  const chunks = []; let size = 0
  for await (const chunk of req) { size += chunk.length; if (size > maxBytes) throw new Error('body too large'); chunks.push(chunk) }
  return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')), bytes: size }
}
export { hasExpressionBilling }
