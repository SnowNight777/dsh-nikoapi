/**
 * NikoAPI dashboard portal (host side).
 *
 * `createPortal({ site, requirePat, fail })` turns the site's real management
 * API into a small, whitelisted operation surface for the plugin entry:
 *
 *   overview, channels, channelDetail, market, personalChanges,
 *   keys, keyDetail, createKey, editKey, deleteKey
 *
 * Security boundaries:
 *  - Every request is pinned to the first origin returned by `site()`; paths are
 *    fixed here. Redirects are refused, cookies are never attached.
 *  - The management PAT is only obtained from `requirePat()` inside calls that
 *    need it, and is only sent to that management origin. Public reads never
 *    carry it. Nothing ever returns the PAT, a model Key (masked or full), an
 *    e-mail address or a raw numeric account id.
 *  - Responses are rebuilt from white-listed fields; upstream rows are never
 *    passed through.
 *  - Writes are preflighted against the same upstream rules the codebase
 *    enforces (name length, quota, expiry, selectable groups, auto groups).
 *    createKey does not guess the new key id (POST returns no data); the
 *    caller locates it by diffing the key directory. deleteKey never retries.
 *
 * Upstream reference: Tangxinyan0904/new-api @ 379b3c8d (verified 2026-12-30).
 * See NikoAPI-v0.2.0/api.md for the full contract.
 */
import { createTransport, reasonText, safeEtag } from './portal/http.js'
import {
  accountKeyFor,
  autoGroupOptionsFrom,
  autoGroupsFromPricing,
  buildMarket,
  channelDetailFromBody,
  channelsFromStatusBody,
  finite,
  groupOptionsFromPricing,
  isRecord,
  keyListPageFromBody,
  keysTotalFromBody,
  normalizeChangeRow,
  normalizeKey,
  noticeFromBody,
  numericRatioMap,
  publicSummaryFromBody,
  performanceDetailFrom,
  safeLabel,
  siteFromStatus,
} from './portal/normalize.js'

const KEY_PAGE_SIZE = 100
const MAX_KEY_PAGES = 1000
const MIN_EXPIRY_MS = 1_000_000_000_000 // 2001-09-09: rejects seconds accidentally passed as ms

const defaultFail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra })

function roundTo(value, digits) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/**
 * @param {object} options
 * @param {() => string} options.site current management origin, e.g. `https://nikoapi.xyz`
 * @param {() => Promise<string>} options.requirePat async management token supplier
 * @param {(code: string, message: string, extra?: object) => Error} [options.fail] error factory
 * @param {typeof fetch} [options.fetch] fetch override for tests
 * @param {() => number} [options.now] clock override for tests (epoch ms)
 * @param {number} [options.timeoutMs]
 * @param {number} [options.maxBytes]
 */
export function createPortal(options = {}) {
  const { site, requirePat, fail: suppliedFail, fetch: fetchImpl, now = () => Date.now(), timeoutMs, maxBytes } = options
  if (typeof site !== 'function') throw new TypeError('createPortal requires site()')
  if (typeof requirePat !== 'function') throw new TypeError('createPortal requires requirePat()')
  const fail = typeof suppliedFail === 'function' ? suppliedFail : defaultFail
  const transport = createTransport({ site, requirePat, fail, fetch: fetchImpl, timeoutMs, maxBytes })

  const badInput = message => fail('bad_input', message)
  const codeOf = error => (typeof error?.code === 'string' && /^[a-z_]+$/.test(error.code) ? error.code : 'upstream')
  const messageOf = error => (typeof error?.message === 'string' && error.message.trim() !== '' ? error.message : '操作失败')

  function errorEntry(source, error) {
    return { source, code: codeOf(error), message: messageOf(error) }
  }

  /**
   * A 2xx response is still refused when `success:false`; a not-found token or
   * channel business error maps to the dedicated code. Server explanations are
   * kept short and never replace the upstream status.
   */
  function expectSuccess(response, { notFoundCode, notFoundMessage } = {}) {
    const body = response?.body
    if (!isRecord(body) || typeof body.success !== 'boolean') throw fail('upstream', '主站返回了意外响应')
    if (body.success === false) {
      const reason = reasonText(body)
      if (notFoundCode && /not found|does not exist|不存在/i.test(reason)) throw fail(notFoundCode, notFoundMessage ?? '记录不存在或已被删除')
      const extra = {}
      if (reason !== '') extra.reason = reason
      const reasonKey = reasonText({ message_key: body.message_key })
      if (reasonKey) extra.reasonKey = reasonKey
      throw fail('upstream', reason === '' ? '主站拒绝了请求' : `主站拒绝了请求：${reason}`, extra)
    }
    return body
  }

  /* ------------------------------------------------------------ shared I/O */

  // The full PUT is a replacement. Never derive it from display defaults if a
  // required field is absent, or copy restrictions from a different Key.
  function editableKey(body, id) {
    const raw = body.data
    const key = normalizeKey(raw)
    if (!key || key.id !== id || typeof raw.name !== 'string' || typeof raw.group !== 'string' ||
        !Number.isSafeInteger(raw.remain_quota) || !Number.isSafeInteger(raw.expired_time) ||
        (raw.expired_time !== -1 && (raw.expired_time <= 0 || !Number.isSafeInteger(raw.expired_time * 1000))) ||
        typeof raw.unlimited_quota !== 'boolean' || typeof raw.model_limits_enabled !== 'boolean' ||
        typeof raw.model_limits !== 'string' || (raw.allow_ips !== null && typeof raw.allow_ips !== 'string') ||
        (raw.allow_user_quota_query !== undefined && typeof raw.allow_user_quota_query !== 'boolean') ||
        (raw.group === 'auto' && (typeof raw.cross_group_retry !== 'boolean' ||
          (raw.auto_groups !== null && (!Array.isArray(raw.auto_groups) || raw.auto_groups.length !== key.autoGroups.length))))) {
      throw fail('incomplete', 'Key 详情响应不完整，请刷新后重试')
    }
    return key
  }

  async function fetchKey(id) {
    const res = await transport.send({ path: `/api/token/${id}`, auth: true })
    const body = expectSuccess(res, { notFoundCode: 'key_not_found', notFoundMessage: 'Key 不存在或已被删除' })
    return {
      key: editableKey(body, id), name: body.data.name, group: body.data.group,
      modelLimits: body.data.model_limits, allowIps: body.data.allow_ips,
      allowUserQuotaQuery: body.data.allow_user_quota_query,
    }
  }

  /** Pricing as the management token's account sees it (usable groups, ratios). */
  async function pricingForManagement() {
    const res = await transport.send({ path: '/api/pricing', auth: true })
    const body = expectSuccess(res)
    // HeaderNavModuleAuth can return a valid *anonymous* catalog for an invalid PAT.
    if (!res.authenticated) throw fail('credential_invalid', '主站未确认分组所属账号，请检查管理令牌')
    if (!isRecord(body.usable_group) || !isRecord(body.group_ratio)) throw fail('upstream', '主站返回了无法解析的分组信息')
    return body
  }

  /** Selectable fixed groups must exist in the account's usable groups. */
  async function preflightFixedGroup(group) {
    const pricing = await pricingForManagement()
    if (!Object.hasOwn(pricing.usable_group, group) || !Object.hasOwn(numericRatioMap(pricing.group_ratio), group)) {
      throw badInput('分组不可用或无权使用')
    }
  }

  /**
   * Upstream semantics (service/group.go, middleware/auth.go, controller/token.go):
   * an empty stored `auto_groups` is accepted and means "inherit the global
   * Auto list". A non-empty list must be a subset of the account's selectable
   * Auto groups and within `max_count`.
   */
  async function preflightAutoGroups(autoGroups) {
    const pricing = await pricingForManagement()
    const ratios = numericRatioMap(pricing.group_ratio)
    const selectable = group => Object.hasOwn(pricing.usable_group, group) && Object.hasOwn(ratios, group)
    if (autoGroups.length === 0) {
      if (!autoGroupsFromPricing(pricing)?.some(selectable)) throw badInput('当前账号没有可用的自动分组，无法使用 auto 分组')
      return
    }
    for (const group of autoGroups) {
      // Explicit choices need not be part of the global default Auto order.
      if (!selectable(group)) throw badInput('自动分组不可用或无权使用')
    }
    const maxCount = await autoGroupLimit()
    if (maxCount !== null && autoGroups.length > maxCount) throw badInput(`自动分组最多选择 ${maxCount} 个`)
  }

  /** `max_count` is advisory: the endpoint needs api_key:read, so failure is tolerated. */
  async function autoGroupLimit() {
    try {
      const res = await transport.send({ path: '/api/token/auto-groups', auth: true })
      const body = expectSuccess(res)
      const raw = finite(body?.data?.max_count)
      return Number.isSafeInteger(raw) && raw > 0 ? raw : null
    } catch {
      return null
    }
  }

  /* -------------------------------------------------------------- overview */

  function stateFor(error) {
    const code = codeOf(error)
    if (code === 'pat_missing' || code === 'no_credentials') return 'missing'
    if (code === 'credential_invalid') return 'unauthorized'
    if (code === 'scope_missing' || code === 'forbidden') return 'forbidden'
    return 'error'
  }

  async function accountPart(origin, status) {
    const currency = status.currency
    try {
      const res = await transport.send({ path: '/api/user/self', auth: true })
      const body = expectSuccess(res)
      const data = isRecord(body.data) ? body.data : null
      const id = finite(data?.id)
      const quota = finite(data?.quota)
      if (data === null || !Number.isSafeInteger(id) || id <= 0 || quota === null) throw fail('upstream', '主站返回的账号信息不完整')
      if (currency.code !== 'TOKENS' && (!currency.quotaPerUnit || !currency.usdToDisplayRate)) throw fail('upstream', '主站余额换算参数不完整')
      const balance = currency.code === 'TOKENS'
        ? roundTo(quota, 6)
        : roundTo((quota / currency.quotaPerUnit) * currency.usdToDisplayRate, 6)
      if (!Number.isFinite(balance)) throw fail('upstream', '主站余额换算参数异常')
      return {
        account: {
          state: 'connected',
          authorized: true,
          balance,
          currency: currency.code,
          symbol: currency.symbol,
          displayName: safeLabel(data.display_name) || safeLabel(data.username),
          group: safeLabel(data.group),
          accountKey: accountKeyFor(origin, id),
          reason: '',
        },
        error: null,
      }
    } catch (error) {
      return {
        account: {
          state: stateFor(error),
          authorized: false,
          balance: null,
          currency: currency.code,
          symbol: currency.symbol,
          displayName: '',
          group: '',
          accountKey: null,
          reason: messageOf(error),
        },
        error: errorEntry('account', error),
      }
    }
  }

  async function keysPart() {
    try {
      const res = await transport.send({ path: '/api/token/?p=1&size=1', auth: true })
      const body = expectSuccess(res)
      const total = keysTotalFromBody(body)
      if (total === null) throw fail('incomplete', 'Key 数量响应不完整，请稍后重试')
      return { keys: { state: 'ok', total }, error: null }
    } catch (error) {
      const state = stateFor(error)
      return { keys: { state: state === 'missing' || state === 'unauthorized' || state === 'forbidden' ? state : 'error', total: null }, error: errorEntry('keys', error) }
    }
  }

  async function noticePart() {
    try {
      const res = await transport.send({ path: '/api/notice' })
      const body = expectSuccess(res)
      return { notice: noticeFromBody(body), error: null }
    } catch (error) {
      return { notice: '', error: errorEntry('notice', error) }
    }
  }

  /**
   * Everything the overview card needs. Account/Key/notice failures are
   * recorded in `errors` and never zero-fill balance; only a failing
   * `/api/status` rejects the whole overview.
   */
  async function overview() {
    const statusBody = expectSuccess(await transport.send({ path: '/api/status' }))
    if (!isRecord(statusBody.data)) throw fail('upstream', '主站状态数据不完整')
    const status = siteFromStatus(statusBody)
    const origin = transport.origin()
    const [accountResult, keysResult, channelsResult, noticeResult] = await Promise.allSettled([
      accountPart(origin, status),
      keysPart(),
      channels(),
      noticePart(),
    ])
    const errors = []
    let account
    if (accountResult.status === 'fulfilled') {
      account = accountResult.value.account
      if (accountResult.value.error !== null) errors.push(accountResult.value.error)
    } else {
      const error = accountResult.reason
      account = { state: 'error', authorized: false, balance: null, currency: status.currency.code, symbol: status.currency.symbol, displayName: '', group: '', accountKey: null, reason: messageOf(error) }
      errors.push(errorEntry('account', error))
    }
    let keys
    if (keysResult.status === 'fulfilled') {
      keys = keysResult.value.keys
      if (keysResult.value.error !== null) errors.push(keysResult.value.error)
    } else {
      const error = keysResult.reason
      keys = { state: 'error', total: null }
      errors.push(errorEntry('keys', error))
    }
    let channelState
    if (channelsResult.status === 'fulfilled') {
      channelState = channelsResult.value
    } else {
      const error = channelsResult.reason
      channelState = {
        authorized: false,
        fallback: 'error',
        updatedAt: null,
        windowStart: null,
        bucketSeconds: null,
        counts: { operational: 0, degraded: 0, failed: 0, unknown: 0 },
        items: [],
      }
      errors.push(errorEntry('channels', error))
    }
    let notice = ''
    if (noticeResult.status === 'fulfilled') {
      notice = noticeResult.value.notice
      if (noticeResult.value.error !== null) errors.push(noticeResult.value.error)
    } else {
      errors.push(errorEntry('notice', noticeResult.reason))
    }
    return {
      fetchedAt: now(),
      site: {
        origin,
        name: status.name,
        version: status.version,
        quotaPerUnit: status.currency.quotaPerUnit,
        currency: status.currency,
        apiInfo: status.apiInfo,
      },
      account,
      keys,
      channels: channelState,
      announcements: status.announcements,
      notice,
      errors,
    }
  }

  /* -------------------------------------------------------------- channels */

  /**
   * Authorized `/api/channel-monitor/status` when the PAT is accepted; falls
   * back to the anonymous `/api/channel-monitor/public-summary` on missing,
   * rejected or unavailable authorization. Only a failing public summary
   * throws. The list never contains per-model rows (use channelDetail).
   */
  async function channels() {
    let fallback
    try {
      const res = await transport.send({ path: '/api/channel-monitor/status', auth: true })
      const normalized = channelsFromStatusBody(expectSuccess(res))
      if (normalized === null) throw fail('upstream', '主站返回了无法解析的渠道状态')
      return normalized
    } catch (error) {
      const state = stateFor(error)
      fallback = state === 'missing' ? 'pat_missing' : state
    }
    const res = await transport.send({ path: '/api/channel-monitor/public-summary' })
    const body = expectSuccess(res)
    const normalized = publicSummaryFromBody(body)
    if (normalized === null) throw fail('upstream', '主站返回了无法解析的渠道摘要')
    return { ...normalized, authorized: false, fallback: fallback ?? 'error' }
  }

  /** Authorized per-channel model breakdown; permission failures throw. */
  async function channelDetail(input = {}) {
    const id = requireId(input?.id, '渠道')
    const res = await transport.send({ path: `/api/channel-monitor/status/${id}`, auth: true })
    const body = expectSuccess(res, { notFoundCode: 'channel_not_found', notFoundMessage: '渠道不存在或当前不可见' })
    const detail = channelDetailFromBody(body)
    if (detail === null || detail.channel.id !== id) throw fail('upstream', '主站返回了无法解析的渠道明细')
    return { authorized: true, ...detail }
  }

  /* ---------------------------------------------------------------- market */

  /** Public model market; toggles to the PAT only when the module requires login. */
  async function sendMarket(path) {
    try {
      return await transport.send({ path })
    } catch (error) {
      if (error?.status !== 401 && error?.status !== 403) throw error
      try {
        return await transport.send({ path, auth: true })
      } catch (retryError) {
        if (stateFor(retryError) !== 'missing') throw retryError
        throw fail('forbidden', '主站的模型广场需要账号授权后才能查看', { status: error.status })
      }
    }
  }

  /**
   * Public pricing catalog + 24h model performance, with display-currency
   * prices per group. A performance failure only degrades `performance`.
   */
  async function market() {
    const [statusRes, pricingRes] = await Promise.all([
      transport.send({ path: '/api/status' }),
      sendMarket('/api/pricing'),
    ])
    const status = expectSuccess(statusRes)
    if (!isRecord(status.data)) throw fail('upstream', '主站状态数据不完整')
    const site = siteFromStatus(status)
    const pricingBody = expectSuccess(pricingRes)
    if (!Array.isArray(pricingBody.data) || !isRecord(pricingBody.usable_group) || !isRecord(pricingBody.group_ratio) ||
        pricingBody.data.some(item => typeof item?.model_name !== 'string' || !item.model_name.trim())) {
      throw fail('upstream', '主站返回了无法解析的价格目录')
    }
    let perfBody = null
    let perfFailureCode
    try {
      const perfRes = await sendMarket('/api/perf-metrics/summary?hours=24')
      const perfParsed = expectSuccess(perfRes)
      if (!isRecord(perfParsed.data)) throw fail('upstream', '主站返回了无法解析的性能数据')
      perfBody = perfParsed
    } catch (error) {
      perfFailureCode = codeOf(error)
    }
    return buildMarket({ pricingBody, site, perfBody, perfFailureCode, fetchedAt: now() })
  }

  /**
   * Per-model performance detail (server buckets with TTFT/latency/success/TPS
   * plus the per-group breakdown). Best-effort like `market()`: a failure
   * degrades to `available:false` with the failure code instead of throwing.
   */
  async function modelPerformance(input = {}) {
    if (!isRecord(input)) throw badInput('参数格式无效')
    const rawModel = input.model
    if (typeof rawModel !== 'string') throw badInput('模型名称无效')
    const model = rawModel.trim()
    if (model === '' || model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) throw badInput('模型名称无效')
    let hours = 24
    if (input.hours !== undefined) {
      if (typeof input.hours !== 'number' || !Number.isInteger(input.hours) || input.hours <= 0 || input.hours > 720) throw badInput('hours 需为 1–720 的整数')
      hours = input.hours
    }
    try {
      const res = await sendMarket(`/api/perf-metrics?model=${encodeURIComponent(model)}&hours=${hours}`)
      const body = expectSuccess(res)
      const detail = performanceDetailFrom(body)
      if (detail === null || detail.model !== model) throw fail('upstream', '主站返回了无法解析的性能数据')
      return { available: true, hours, ...detail }
    } catch (error) {
      return { available: false, hours, model, code: codeOf(error), seriesSchema: '', summary: null, windowStart: null, windowEnd: null, series: [], groups: [] }
    }
  }

  /* ------------------------------------------------------- personal changes */

  /**
   * Account-specific prices via `GET /api/pricing?view=changes` with ETag.
   * `viewer_id` is checked to be a positive account id and only its hash is
   * returned; a different account produces a different `accountKey`.
   */
  async function personalChanges(input = {}) {
    if (input !== null && input !== undefined && !isRecord(input)) throw badInput('参数格式无效')
    const etag = safeEtag(input?.etag) ?? undefined
    const res = await transport.send({ path: '/api/pricing?view=changes', auth: true, etag, notModified: true })
    if (res.notModified) return { notModified: true, etag: res.etag ?? etag ?? null }
    const body = expectSuccess(res)
    const viewerId = finite(body.viewer_id)
    if (!Number.isSafeInteger(viewerId) || viewerId <= 0) throw fail('upstream', '主站未能确认账号身份，请检查管理令牌')
    if (!Array.isArray(body.data) || !isRecord(body.group_ratio)) throw fail('upstream', '主站返回了无法解析的价格数据')
    const groupRatio = numericRatioMap(body.group_ratio)
    if (Object.keys(groupRatio).length !== Object.keys(body.group_ratio).length) throw fail('upstream', '主站返回了异常的个人倍率')
    const rows = body.data.map(normalizeChangeRow)
    if (rows.some(row => !row || row.quotaType === null || !row.groups.length ||
        row.groups.some(group => group !== 'all' && !Object.hasOwn(groupRatio, group))) ||
        new Set(rows.map(row => row.model)).size !== rows.length) throw fail('upstream', '主站返回了无法解析的价格数据')
    return {
      notModified: false,
      verified: true,
      accountKey: accountKeyFor(transport.origin(), viewerId),
      etag: res.etag ?? null,
      groupRatio,
      rows,
    }
  }

  /* ------------------------------------------------------------------ keys */

  /**
   * One key's editable state plus the option lists the editor needs. The
   * option lookups are best-effort and never fail the key read.
   */
  async function keyDetail(input = {}) {
    const id = requireId(input?.id, 'Key')
    const [tokenRes, pricingRes, autoRes] = await Promise.allSettled([
      transport.send({ path: `/api/token/${id}`, auth: true }),
      transport.send({ path: '/api/pricing', auth: true }),
      transport.send({ path: '/api/token/auto-groups', auth: true }),
    ])
    if (tokenRes.status === 'rejected') throw tokenRes.reason
    const body = expectSuccess(tokenRes.value, { notFoundCode: 'key_not_found', notFoundMessage: 'Key 不存在或已被删除' })
    const key = editableKey(body, id)
    let pricingBody = null
    if (pricingRes.status === 'fulfilled') {
      try {
        const parsed = expectSuccess(pricingRes.value)
        if (pricingRes.value.authenticated && isRecord(parsed.usable_group)) pricingBody = parsed
      } catch {
        pricingBody = null
      }
    }
    let autoBody = null
    if (autoRes.status === 'fulfilled') {
      try {
        autoBody = expectSuccess(autoRes.value)
      } catch {
        autoBody = null
      }
    }
    return {
      ...key,
      groupOptions: pricingBody === null ? null : groupOptionsFromPricing(pricingBody),
      autoGroupOptions: autoGroupOptionsFrom(autoBody, pricingBody),
    }
  }

  /** Complete, consistent key directory (every page verified). */
  async function keys() {
    const items = []
    const seen = new Set()
    let total = null
    for (let page = 1; page <= MAX_KEY_PAGES; page += 1) {
      const res = await transport.send({ path: `/api/token/?p=${page}&size=${KEY_PAGE_SIZE}`, auth: true })
      const body = expectSuccess(res)
      const parsed = keyListPageFromBody(body, page, KEY_PAGE_SIZE)
      if (parsed === null) throw fail('incomplete', 'Key 列表响应不完整，请刷新后重试')
      if (page === 1) total = parsed.total
      if (parsed.total !== total) throw fail('incomplete', 'Key 列表在读取过程中发生变化，请刷新后重试')
      if (items.length + parsed.items.length > total) throw fail('incomplete', 'Key 列表响应不完整，请刷新后重试')
      for (const item of parsed.items) {
        if (seen.has(item.id)) throw fail('incomplete', 'Key 列表出现重复条目，请刷新后重试')
        seen.add(item.id)
        items.push(item)
      }
      if (items.length === total) return { keys: items, total, fetchedAt: now() }
      if (parsed.items.length === 0) throw fail('incomplete', 'Key 列表响应不完整，请刷新后重试')
    }
    throw fail('incomplete', 'Key 列表页数超出安全上限，请刷新后重试')
  }

  function requireId(value, label) {
    let id = value
    if (typeof id === 'string' && /^\d+$/.test(id.trim())) id = Number(id.trim())
    if (!Number.isSafeInteger(id) || id <= 0) throw badInput(`${label} ID 无效`)
    return id
  }

  function validateName(value) {
    if (typeof value !== 'string') throw badInput('请填写 Key 名称')
    const name = value.trim()
    if (name === '') throw badInput('请填写 Key 名称')
    if (/[\u0000-\u001f\u007f]/.test(name)) throw badInput('Key 名称不能包含控制字符')
    if (!safeLabel(name)) throw badInput('请填写名称，不要粘贴密钥或邮箱')
    if (Buffer.byteLength(name, 'utf8') > 50) throw badInput('Key 名称过长（最多 50 字节，约 16 个汉字）')
    return name
  }

  function validateRemainQuota(value) {
    let n = value
    if (typeof n === 'string' && /^\d+$/.test(n.trim())) n = Number(n.trim())
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw badInput('额度必须是不小于 0 的整数（单位：quota）')
    return n
  }

  /** `null` / `-1` → never expire (-1); milliseconds → unix seconds. */
  function validateExpiresInput(value) {
    if (value === null || value === -1) return -1
    let n = value
    if (typeof n === 'string' && /^\d+$/.test(n.trim())) n = Number(n.trim())
    if (!Number.isSafeInteger(n)) throw badInput('有效期时间戳无效')
    if (n <= 0) throw badInput('有效期时间戳无效')
    if (n < MIN_EXPIRY_MS) throw badInput('有效期需为毫秒时间戳')
    const seconds = Math.floor(n / 1000)
    if (!Number.isSafeInteger(seconds) || seconds <= 0) throw badInput('有效期时间戳无效')
    return seconds
  }

  function validateModelLimitsInput(value) {
    let parts
    if (value === null) parts = []
    else if (typeof value === 'string') parts = value.split(',')
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item !== 'string') throw badInput('模型限制格式无效')
      }
      parts = value.flatMap(item => item.split(','))
    } else throw badInput('模型限制格式无效')
    const out = []
    for (const part of parts) {
      const model = part.trim()
      if (model === '') continue
      if (/[\u0000-\u001f\u007f]/.test(model)) throw badInput('模型限制包含无效字符')
      if (!out.includes(model)) out.push(model)
    }
    return out
  }

  function validateAllowIpsInput(value) {
    if (value === null || value === '') return []
    let parts
    if (typeof value === 'string') parts = value.split(/[\s,]+/)
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item !== 'string') throw badInput('IP 白名单格式无效')
      }
      parts = value.flatMap(item => item.split(/[\s,]+/))
    } else throw badInput('IP 白名单格式无效')
    const out = []
    for (const part of parts) {
      const ip = part.trim()
      if (ip === '') continue
      if (/[\u0000-\u001f\u007f]/.test(ip)) throw badInput('IP 白名单包含无效字符')
      if (!out.includes(ip)) out.push(ip)
    }
    return out
  }

  /** '' = inherit the account group; 'auto' = automatic group routing. */
  function validateGroupInput(value) {
    if (typeof value !== 'string') throw badInput('分组格式无效')
    const group = value.trim()
    if (group === '') return ''
    if (/[\u0000-\u001f\u007f]/.test(group)) throw badInput('分组包含无效字符')
    if (Buffer.byteLength(group, 'utf8') > 128) throw badInput('分组名称过长')
    return group
  }

  function validateAutoGroupsInput(value) {
    if (value === null) return []
    if (!Array.isArray(value)) throw badInput('自动分组格式无效')
    const out = []
    for (const item of value) {
      if (typeof item !== 'string') throw badInput('自动分组格式无效')
      const group = item.trim()
      if (group === '') continue
      if (group === 'auto' || /[\u0000-\u001f\u007f]/.test(group)) throw badInput('自动分组格式无效')
      if (!out.includes(group)) out.push(group)
    }
    return out
  }

  function requireBool(value, label) {
    if (typeof value !== 'boolean') throw badInput(`${label} 需为布尔值`)
    return value
  }

  /**
   * Create a key. The upstream POST returns no body data, so this returns
   * `{created, name}` and never guesses an id: the caller locates the new row
   * by diffing the directory. The model Key secret is never returned here.
   */
  async function createKey(input = {}) {
    if (!isRecord(input)) throw badInput('Key 参数格式无效')
    const name = validateName(input.name)
    const group = input.group === undefined || input.group === null ? '' : validateGroupInput(input.group)
    const unlimitedQuota = input.unlimitedQuota === undefined ? false : requireBool(input.unlimitedQuota, 'unlimitedQuota')
    const remainQuota = input.remainQuota === undefined ? 0 : validateRemainQuota(input.remainQuota)
    const expiresSeconds = input.expiresAt === undefined ? -1 : validateExpiresInput(input.expiresAt)
    const modelLimitsEnabled = input.modelLimitsEnabled === undefined ? false : requireBool(input.modelLimitsEnabled, 'modelLimitsEnabled')
    const modelLimits = input.modelLimits === undefined ? [] : validateModelLimitsInput(input.modelLimits)
    const allowIps = input.allowIps === undefined || input.allowIps === null ? [] : validateAllowIpsInput(input.allowIps)
    const allowUserQuotaQuery = input.allowUserQuotaQuery === undefined ? true : requireBool(input.allowUserQuotaQuery, 'allowUserQuotaQuery')
    let autoGroups = []
    let crossGroupRetry = false
    if (group === 'auto') {
      autoGroups = input.autoGroups === undefined || input.autoGroups === null ? [] : validateAutoGroupsInput(input.autoGroups)
      crossGroupRetry = input.crossGroupRetry === undefined ? false : requireBool(input.crossGroupRetry, 'crossGroupRetry')
      await preflightAutoGroups(autoGroups)
    } else if (group !== '') {
      await preflightFixedGroup(group)
    }
    const json = {
      name,
      group,
      expired_time: expiresSeconds,
      remain_quota: remainQuota,
      unlimited_quota: unlimitedQuota,
      model_limits_enabled: modelLimitsEnabled,
      model_limits: modelLimits.join(','),
      allow_ips: allowIps.join('\n'),
      cross_group_retry: group === 'auto' ? crossGroupRetry : false,
      auto_groups: group === 'auto' ? autoGroups : [],
      allow_user_quota_query: allowUserQuotaQuery,
    }
    const res = await transport.send({ path: '/api/token/', method: 'POST', auth: true, json })
    expectSuccess(res)
    return { created: true, name }
  }

  /**
   * Patch one key. Unspecified fields are preserved from the server's current
   * state (one GET first). Group-selection-only edits use
   * `PUT /api/token/:id/group`; everything else is a full `PUT /api/token/`
   * with the merged, validated row. The response carries the masked key.
   */
  async function editKey(input = {}) {
    if (!isRecord(input)) throw badInput('Key 参数格式无效')
    const id = requireId(input.id, 'Key')
    const has = key => Object.hasOwn(input, key) && input[key] !== undefined
    const patch = {}
    if (has('name')) patch.name = validateName(input.name)
    if (has('group')) patch.group = input.group === null ? '' : validateGroupInput(input.group)
    if (has('autoGroups')) patch.autoGroups = input.autoGroups === null ? [] : validateAutoGroupsInput(input.autoGroups)
    if (has('crossGroupRetry')) patch.crossGroupRetry = requireBool(input.crossGroupRetry, 'crossGroupRetry')
    if (has('unlimitedQuota')) patch.unlimitedQuota = requireBool(input.unlimitedQuota, 'unlimitedQuota')
    if (has('remainQuota')) patch.remainQuota = validateRemainQuota(input.remainQuota)
    if (has('expiresAt')) patch.expiresSeconds = validateExpiresInput(input.expiresAt)
    if (has('modelLimitsEnabled')) patch.modelLimitsEnabled = requireBool(input.modelLimitsEnabled, 'modelLimitsEnabled')
    if (has('modelLimits')) patch.modelLimits = validateModelLimitsInput(input.modelLimits)
    if (has('allowIps')) patch.allowIps = input.allowIps === null ? [] : validateAllowIpsInput(input.allowIps)
    if (has('allowUserQuotaQuery')) patch.allowUserQuotaQuery = requireBool(input.allowUserQuotaQuery, 'allowUserQuotaQuery')
    const provided = Object.keys(patch)
    if (provided.length === 0) throw badInput('没有需要修改的内容')

    const original = await fetchKey(id)
    const current = original.key
    const finalName = has('name') ? patch.name : original.name
    const finalGroup = has('group') ? patch.group : original.group
    const groupChanged = has('group') && patch.group !== original.group
    const finalUnlimited = has('unlimitedQuota') ? patch.unlimitedQuota : current.unlimitedQuota
    const finalRemain = has('remainQuota') ? patch.remainQuota : current.remainQuota
    if (!Number.isSafeInteger(finalRemain) || finalRemain < 0) throw badInput('Key 当前额度数据无效，请刷新后重试')
    const finalExpiresSeconds = has('expiresAt')
      ? patch.expiresSeconds
      : current.expiresAt === null ? -1 : Math.floor(current.expiresAt / 1000)
    const finalModelLimitsEnabled = has('modelLimitsEnabled') ? patch.modelLimitsEnabled : current.modelLimitsEnabled
    const finalModelLimits = has('modelLimits') ? patch.modelLimits.join(',') : original.modelLimits
    const finalAllowIps = has('allowIps') ? patch.allowIps.join('\n') : original.allowIps
    const finalAllowUserQuotaQuery = has('allowUserQuotaQuery') ? patch.allowUserQuotaQuery : original.allowUserQuotaQuery
    let finalAutoGroups = []
    let finalCrossGroupRetry = false
    if (finalGroup === 'auto') {
      finalAutoGroups = has('autoGroups') ? patch.autoGroups : current.group === 'auto' ? current.autoGroups : []
      finalCrossGroupRetry = has('crossGroupRetry') ? patch.crossGroupRetry : current.group === 'auto' ? current.crossGroupRetry : false
      if (has('autoGroups') || current.group !== 'auto') await preflightAutoGroups(finalAutoGroups)
    } else if (groupChanged && finalGroup !== '') {
      await preflightFixedGroup(finalGroup)
    }

    // The group-only route rejects the empty inherit-account value.
    const onlyGroupEdit = finalGroup !== '' && provided.every(key => key === 'group' || key === 'autoGroups' || key === 'crossGroupRetry')
    let res
    if (onlyGroupEdit) {
      const json = finalGroup === 'auto'
        ? { group: 'auto', auto_groups: finalAutoGroups, cross_group_retry: finalCrossGroupRetry }
        : { group: finalGroup }
      res = await transport.send({ path: `/api/token/${id}/group`, method: 'PUT', auth: true, json })
    } else {
      // `status` is deliberately omitted: UpdateToken leaves it untouched and
      // does not run its "cannot enable an expired/exhausted key" guard.
      const json = {
        id,
        name: finalName,
        group: finalGroup,
        expired_time: finalExpiresSeconds,
        remain_quota: finalRemain,
        unlimited_quota: finalUnlimited,
        model_limits_enabled: finalModelLimitsEnabled,
        model_limits: finalModelLimits,
        allow_ips: finalAllowIps,
        allow_user_quota_query: finalAllowUserQuotaQuery,
        cross_group_retry: finalGroup === 'auto' ? finalCrossGroupRetry : false,
      }
      if (finalGroup === 'auto') json.auto_groups = finalAutoGroups
      res = await transport.send({ path: '/api/token/', method: 'PUT', auth: true, json })
    }
    const body = expectSuccess(res, { notFoundCode: 'key_not_found', notFoundMessage: 'Key 不存在或已被删除' })
    let key = normalizeKey(body.data)
    if (key === null || key.id !== id) {
      try {
        key = (await fetchKey(id)).key
      } catch {
        return { updated: true, key: null, refreshRequired: true }
      }
    }
    return { updated: true, key }
  }

  /**
   * Delete one key on the server. Never retried here: a lost response must be
   * reconciled by the caller (refresh the directory), not deleted twice.
   */
  async function deleteKey(input = {}) {
    const id = requireId(input?.id, 'Key')
    if (input.confirmed !== true) throw badInput('永久删除必须再次确认')
    const res = await transport.send({ path: `/api/token/${id}`, method: 'DELETE', auth: true })
    expectSuccess(res, { notFoundCode: 'key_not_found', notFoundMessage: 'Key 不存在或已被删除' })
    return { deleted: true, id }
  }

  return { overview, channels, channelDetail, market, modelPerformance, personalChanges, keys, keyDetail, createKey, editKey, deleteKey }
}

export default createPortal
