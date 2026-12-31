/**
 * Host portal tests (task-3). Self-contained: every upstream response is a
 * local fixture, fetch is injected, no network, no credential storage, no
 * writes to the original project. Run with:
 *   node --test NikoAPI-v0.2.0/dsh-nikoapi/test/portal.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPortal } from '../lib/portal.js'
import { accountKeyFor } from '../lib/portal/normalize.js'
import { comparePersonal, privateSnapshot } from '../lib/price-alerts.js'

const ORIGIN = 'https://nikoapi.xyz'
const PAT = 'nap_test_management_token_do_not_echo'
const NOW = 1_800_000_000_000

const FIRST_CHANNEL = {
  id: 5,
  public_name: 'codex-Pro',
  name_color: '#0FD212',
  group_category: 'GPT',
  group_ratio: 0.5,
  public_enabled: true,
  status: 'operational',
  success_rate: 99.5,
  success_count: 199,
  failure_count: 1,
  average_duration_ms: 2500.5,
  average_first_token_ms: 800,
  display_first_token_ms: 600,
  first_token_samples: 120,
  cache_enabled: true,
  cache_read_tokens: 10,
  cache_input_tokens: 100,
  cache_hit_rate: 10,
  cache_display_rate: 20,
  cache_hit_threshold: 1,
  cache_hit_share: null,
  cache_hit_count: 10,
  cache_request_count: 100,
  timeline: [
    { start_at: 1798613473, status: 'operational', success_rate: 100, success_count: 1, failure_count: 0, average_duration_ms: 100 },
    { start_at: 1798613773, status: 'degraded', success_rate: 50, success_count: 1, failure_count: 1, average_duration_ms: null },
  ],
}
const SECOND_CHANNEL = {
  id: 9,
  public_name: '生图专用',
  name_color: 'red; background:url(x)',
  group_category: 'Chinese models and others',
  group_ratio: 0.1,
  public_enabled: true,
  status: 'failed',
  success_rate: null,
  success_count: 0,
  failure_count: 0,
  average_duration_ms: null,
  display_first_token_ms: null,
  first_token_samples: 0,
  cache_enabled: false,
  cache_hit_rate: null,
  cache_display_rate: null,
  timeline: [],
}

const STATUS_BODY = {
  success: true,
  data: {
    version: '2026.12.20-379b3c8d',
    system_name: 'NikoAPI',
    quota_per_unit: 500000,
    quota_display_type: 'CNY',
    usd_exchange_rate: 7,
    custom_currency_exchange_rate: 1,
    custom_currency_symbol: '陇',
    price: 1,
    api_info_enabled: true,
    api_info: [{ id: 1, route: '主站', url: 'https://nikoapi.xyz', description: '主站线路', color: 'blue' }],
    announcements_enabled: true,
    announcements: [{ id: 9, type: 'success', content: '公告正文', publishDate: '2026-12-30T03:00:00.000Z', extra: '' }],
    api_key_notice: 'notice text',
  },
}

const SELF_BODY = {
  success: true,
  data: {
    id: 42,
    username: 'traveler',
    display_name: '旅行者',
    group: 'vip',
    quota: 6430000,
    used_quota: 10,
    email: 'private@example.com',
    password: 'never-echo-this',
    access_token: 'nap_never_echo_this',
  },
}

const AUTHORIZED_CHANNELS = {
  success: true,
  data: {
    last_updated_at: 1798617073,
    window_start: 1798613473,
    bucket_seconds: 300,
    counts: { operational: 1, degraded: 0, failed: 1, unknown: 0 },
    items: [FIRST_CHANNEL, SECOND_CHANNEL],
  },
}

const PUBLIC_SUMMARY = {
  success: true,
  data: {
    last_updated_at: 1798617100,
    counts: { operational: 1, degraded: 0, failed: 1, unknown: 0 },
    monitors: [
      { id: 5, public_name: 'codex-Pro', name_color: '#0FD212', status: 'operational', success_rate: 99.5 },
      { id: 9, public_name: '生图专用', name_color: '#123456', status: 'failed', success_rate: null },
    ],
  },
}

const TOKEN_AUTO_GROUPS_BODY = { success: true, data: { groups: ['自动组A', '自动组B'], max_count: 2 } }

const MANAGE_PRICING_BODY = {
  success: true,
  data: [],
  usable_group: { 'codex-Pro': '不降智', '生图专用': '', '自动组A': '自动组说明' },
  group_ratio: { 'codex-Pro': 0.13, '生图专用': 0.1, '自动组A': 0.5 },
  auto_groups: ['自动组A', '自动组B'],
}

function rawToken(overrides = {}) {
  return {
    id: 11,
    user_id: 42,
    key: 'sk-masked-secret-abcdef',
    status: 1,
    name: '日常开发',
    created_time: 1798600000,
    accessed_time: 1798610000,
    expired_time: 1800000000,
    remain_quota: 500000,
    unlimited_quota: false,
    model_limits_enabled: true,
    model_limits: 'gpt-6.3-astra, deepseek-v4.1-flash',
    allow_ips: '1.2.3.4\n2001:db8::1',
    used_quota: 100,
    today_quota: 5,
    group: 'codex-Pro',
    cross_group_retry: false,
    allow_user_quota_query: true,
    auto_groups: null,
    ...overrides,
  }
}

function tokenBody(overrides = {}) {
  return { success: true, message: '', data: rawToken(overrides) }
}

const MARKET_PRICING_BODY = {
  success: true,
  pricing_version: 'a42d372ccf0b5dd13ecf71203521f9d2',
  usable_group: { 'codex-Pro': '不降智', Grok: '全Heavy账号', 视频专用: '视频' },
  group_ratio: { 'codex-Pro': 0.5, Grok: 0.2, 视频专用: 1 },
  auto_groups: [],
  vendors: [
    { id: 3, name: 'Google', icon: 'Gemini.Color' },
    { id: 6, name: 'Vivgrid' },
  ],
  supported_endpoint: {
    openai: { path: '/v1/chat/completions', method: 'POST' },
    'image-generation': { path: '/v1/images/generations', method: 'POST' },
  },
  model_order: { recommended: ['glm-plain'], requests: ['gpt-request', 'glm-plain'], tokens: ['glm-plain'] },
  data: [
    {
      model_name: 'glm-plain',
      description: '智谱 GLM 模型。',
      icon: 'Zhipu.Color',
      tags: 'Reasoning,Tools',
      vendor_id: 6,
      quota_type: 0,
      model_ratio: 12,
      model_price: 0,
      completion_ratio: 5,
      cache_ratio: 0.25,
      enable_groups: ['codex-Pro', 'Grok'],
      supported_endpoint_types: ['openai'],
    },
    {
      model_name: 'gpt-request',
      quota_type: 1,
      model_ratio: 0,
      model_price: 0.15,
      completion_ratio: 0,
      enable_groups: ['Grok'],
      supported_endpoint_types: ['openai', 'openai-response'],
    },
    {
      model_name: 'grok-dynamic',
      quota_type: 1,
      model_ratio: 0,
      model_price: 0.15,
      completion_ratio: 0,
      billing_mode: 'tiered_expr',
      billing_expr: 'len < 200000 ? tier("默认", p * 2 + c * 6) : tier("原价", p * 4 + c * 12)',
      ordinary_pricing: true,
      enable_groups: ['Grok'],
      supported_endpoint_types: ['openai'],
    },
    {
      model_name: 'seedance-task',
      quota_type: 0,
      model_ratio: 37.5,
      model_price: 0,
      completion_ratio: 1,
      billing_mode: 'tiered_expr',
      billing_expr: 'u("resolution") == "480p" ? tier("480p", u("seconds") * 0.3) : tier("1080p", u("seconds") * 1.2)',
      enable_groups: ['视频专用'],
      supported_endpoint_types: ['openai'],
      billing_usage_schema: {
        resolution: { enum: ['480p', '1080p'], description: { en: 'Resolution', zh: '分辨率' } },
        seconds: { type: 'number', unit: 'second', description: { en: 'Video duration', zh: '视频时长' } },
      },
      billing_plugin_variants: [
        {
          plugin_key: 'sd25_video',
          plugin_name: 'SD2.5',
          icon: 'text:X',
          billing_mode: 'tiered_expr',
          billing_expr: 'u("seconds") * 0.5',
          billing_usage_schema: { seconds: { type: 'number', unit: 'second', description: { en: 'Duration' } } },
          billing_usage_examples: [{ label: '720P · 5秒', facts: { seconds: 5 } }],
        },
        {
          plugin_key: 'alibaba',
          plugin_name: 'Alibaba Bailian',
          icon: 'Bailian.Color',
          billing_mode: 'tiered_expr',
          billing_expr: 'u("seconds") * 0.4',
          billing_usage_schema: { seconds: { type: 'number', unit: 'second' } },
        },
      ],
    },
    {
      model_name: 'task-unconfigured',
      quota_type: 0,
      model_ratio: 10,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: ['视频专用'],
      billing_usage_schema: { seconds: { unit: 'second' } },
    },
    {
      model_name: 'ratio-zero',
      quota_type: 0,
      model_ratio: 0,
      model_price: 0,
      completion_ratio: 1,
      enable_groups: ['Grok'],
    },
    {
      model_name: 'missing-ratio-group',
      quota_type: 0,
      model_ratio: 1,
      completion_ratio: 2,
      enable_groups: ['Grok', '未配置组'],
    },
  ],
}

const PERF_SUMMARY_BODY = {
  success: true,
  data: {
    summary: { avg_latency_ms: 1200, success_rate: 99.5, avg_tps: 42.5 },
    window_start: 1798610400,
    window_end: 1798696800,
    models: [{ model_name: 'glm-plain', avg_latency_ms: 900, success_rate: 99.8, avg_tps: 60.2 }],
    recent_success_series: {
      'glm-plain': [{ ts: 1798610400, success_rate: 100 }, { ts: 1798614000, success_rate: 99.5 }],
      'not-in-summary': [{ ts: 1798610400, success_rate: 99 }],
    },
  },
}

const PERF_DETAIL_BODY = {
  success: true,
  data: {
    model_name: 'glm-plain',
    series_schema: 'hourly',
    summary: { avg_latency_ms: 1100, success_rate: 99.7, avg_tps: 55.5 },
    window_start: 1798610400,
    window_end: 1798696800,
    series: [
      { ts: 1798610400, avg_ttft_ms: 420, avg_latency_ms: 1100, success_rate: 100, avg_tps: 60 },
      { ts: 1798614000, avg_ttft_ms: 480, avg_latency_ms: 1200, success_rate: 99.4, avg_tps: 51 },
    ],
    groups: [
      {
        group: 'codex-Pro',
        avg_ttft_ms: 400,
        avg_latency_ms: 1000,
        success_rate: 99.9,
        avg_tps: 61,
        series: [{ ts: 1798610400, avg_ttft_ms: 400, avg_latency_ms: 1000, success_rate: 100, avg_tps: 61 }],
      },
    ],
  },
}

function respond(status, body, headers = {}) {
  return { status, body, headers }
}

function jsonResponse(status, body, headers = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

/**
 * @param {object} options
 * @param {Record<string, any>} options.routes key = `METHOD /path?search`; value = `{status, body, headers}` | handler(ctx)
 */
function setup({ routes = {}, pat = PAT, site = ORIGIN, requirePatImpl, fail, now = () => NOW, timeoutMs, maxBytes } = {}) {
  const calls = []
  const fetchImpl = async (url, init) => {
    const parsed = new URL(url)
    const method = init.method ?? 'GET'
    const key = `${method} ${parsed.pathname}${parsed.search}`
    calls.push({
      url: parsed.href,
      origin: parsed.origin,
      path: parsed.pathname,
      search: parsed.search,
      method,
      headers: { ...init.headers },
      body: init.body === undefined ? undefined : JSON.parse(init.body),
      redirect: init.redirect,
      credentials: init.credentials,
    })
    const handler = routes[key] ?? routes[`${method} ${parsed.pathname}`]
    if (handler === undefined) throw new Error(`unexpected request: ${key}`)
    const spec = typeof handler === 'function' ? await handler({ url: parsed, init, method, key }) : handler
    if (spec instanceof Response) return spec
    const headers = spec.headers ?? (init.headers.authorization ? { 'auth-version': 'fixture' } : {})
    return jsonResponse(spec.status ?? 200, spec.body === undefined ? null : spec.body, headers)
  }
  const portal = createPortal({
    site: typeof site === 'function' ? site : () => site,
    requirePat: requirePatImpl ?? (async () => {
      if (pat === null) throw Object.assign(new Error('save a management token first'), { code: 'pat_missing' })
      return pat
    }),
    fail,
    fetch: fetchImpl,
    now,
    timeoutMs,
    maxBytes,
  })
  return { portal, calls }
}

async function rejectsWith(promise, code, check) {
  await assert.rejects(promise, error => {
    assert.equal(error.code, code, `expected code ${code}, got ${error.code}: ${error.message}`)
    if (check) check(error)
    return true
  })
}

function call(calls, method, target, search = '') {
  let path = target
  let query = search
  const at = target.indexOf('?')
  if (at >= 0) {
    path = target.slice(0, at)
    query = target.slice(at)
  }
  return calls.find(entry => entry.method === method && entry.path === path && entry.search === query)
}

/* ===================================================================== */
/* overview                                                               */
/* ===================================================================== */

test('overview: account balance, channels, keys total and notices; secrets minimized', async () => {
  const { portal, calls } = setup({
    routes: {
      'GET /api/status': { body: STATUS_BODY },
      'GET /api/notice': { body: { success: true, data: '> 主站公告' } },
      'GET /api/user/self': { body: SELF_BODY },
      'GET /api/token/?p=1&size=1': { body: { success: true, data: { page: 1, page_size: 1, total: 3, items: [{ id: 11 }] } } },
      'GET /api/channel-monitor/status': { body: AUTHORIZED_CHANNELS },
    },
  })
  const result = await portal.overview()
  assert.equal(result.fetchedAt, NOW)
  assert.equal(result.site.origin, ORIGIN)
  assert.equal(result.site.name, 'NikoAPI')
  assert.equal(result.site.version, '2026.12.20-379b3c8d')
  assert.equal(result.site.quotaPerUnit, 500000)
  assert.deepEqual(result.site.currency, { code: 'CNY', symbol: '¥', quotaPerUnit: 500000, usdExchangeRate: 7, usdToDisplayRate: 7, price: 1 })
  assert.equal(result.site.apiInfo.length, 1)
  assert.equal(result.site.apiInfo[0].url, ORIGIN)

  assert.equal(result.account.state, 'connected')
  assert.equal(result.account.authorized, true)
  // 6,430,000 quota / 500,000 per USD * 7 CNY per USD = 90.02
  assert.equal(result.account.balance, 90.02)
  assert.equal(result.account.currency, 'CNY')
  assert.equal(result.account.symbol, '¥')
  assert.equal(result.account.displayName, '旅行者')
  assert.equal(result.account.group, 'vip')
  assert.equal(result.account.accountKey, accountKeyFor(ORIGIN, 42))
  assert.match(result.account.accountKey, /^[0-9a-f]{24}$/)

  assert.deepEqual(result.keys, { state: 'ok', total: 3 })
  assert.equal(result.channels.authorized, true)
  assert.equal(result.channels.items.length, 2)
  assert.deepEqual(result.channels.counts, { operational: 1, degraded: 0, failed: 1, unknown: 0 })
  assert.equal(result.channels.updatedAt, 1798617073000)
  assert.equal(result.notice, '> 主站公告')
  assert.deepEqual(result.announcements, [{ id: 9, type: 'success', content: '公告正文', at: Date.parse('2026-12-30T03:00:00.000Z') }])
  assert.deepEqual(result.errors, [])

  // No account id, e-mail, password, PAT or key secret may appear anywhere.
  const serialized = JSON.stringify(result)
  for (const secret of ['private@example.com', 'never-echo-this', PAT, 'nap_never_echo_this', 'sk-masked']) {
    assert.equal(serialized.includes(secret), false, `leaked ${secret}`)
  }
  assert.equal('id' in result.account, false)

  // Every request is pinned to the origin, manual-redirect, credential-less to the browser.
  for (const entry of calls) {
    assert.equal(entry.origin, ORIGIN)
    assert.equal(entry.redirect, 'manual')
    assert.equal(entry.credentials, 'omit')
  }
  const selfCall = call(calls, 'GET', '/api/user/self')
  assert.equal(selfCall.headers.authorization, `Bearer ${PAT}`)
  const statusCall = call(calls, 'GET', '/api/status')
  assert.equal(statusCall.headers.authorization, undefined)
  const noticeCall = call(calls, 'GET', '/api/notice')
  assert.equal(noticeCall.headers.authorization, undefined)
  const channelsCall = call(calls, 'GET', '/api/channel-monitor/status')
  assert.equal(channelsCall.headers.authorization, `Bearer ${PAT}`)
})

test('overview: 403 scope on profile/keys degrades account and keys without zero balance; channels falls back publicly', async () => {
  const { portal } = setup({
    routes: {
      'GET /api/status': { body: STATUS_BODY },
      'GET /api/notice': { body: { success: true, data: '' } },
      'GET /api/user/self': { status: 403, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: profile:read', message_params: { scope: 'profile:read' } } },
      'GET /api/token/?p=1&size=1': { status: 403, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:read', message_params: { scope: 'api_key:read' } } },
      'GET /api/channel-monitor/status': { status: 403, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:read', message_params: { scope: 'api_key:read' } } },
      'GET /api/channel-monitor/public-summary': { body: PUBLIC_SUMMARY },
    },
  })
  const result = await portal.overview()
  assert.equal(result.account.state, 'forbidden')
  assert.equal(result.account.authorized, false)
  assert.equal(result.account.balance, null)
  assert.notEqual(result.account.balance, 0)
  assert.equal(result.account.reason, '管理令牌缺少所需权限：profile:read')
  assert.equal(result.keys.state, 'forbidden')
  assert.equal(result.keys.total, null)
  assert.equal(result.channels.authorized, false)
  assert.equal(result.channels.fallback, 'forbidden')
  assert.equal(result.channels.items.length, 2)
  assert.equal(result.channels.items[0].rate, 99.5)
  assert.equal(result.channels.items[0].requests, null)
  const sources = result.errors.map(entry => entry.source).sort()
  assert.deepEqual(sources, ['account', 'keys'])
  assert.equal(result.errors.find(entry => entry.source === 'account').code, 'scope_missing')
  assert.equal(result.errors.find(entry => entry.source === 'account').message, '管理令牌缺少所需权限：profile:read')
})

test('overview: missing PAT and rejected PAT never throw from the account side', async () => {
  const routes = {
    'GET /api/status': { body: STATUS_BODY },
    'GET /api/notice': { body: { success: true, data: '' } },
    'GET /api/channel-monitor/public-summary': { body: PUBLIC_SUMMARY },
  }
  const missing = setup({ routes, pat: null })
  const missingResult = await missing.portal.overview()
  assert.equal(missingResult.account.state, 'missing')
  assert.equal(missingResult.account.balance, null)
  assert.equal(missingResult.keys.state, 'missing')
  assert.equal(missingResult.channels.fallback, 'pat_missing')
  const publicCall = call(missing.calls, 'GET', '/api/channel-monitor/public-summary')
  assert.equal(publicCall.headers.authorization, undefined)

  const invalid = setup({
    routes: {
      ...routes,
      'GET /api/user/self': { status: 401, body: { success: false, message: 'Unauthorized, invalid access token' } },
      'GET /api/token/?p=1&size=1': { status: 401, body: { success: false, message: 'Unauthorized, invalid access token' } },
      'GET /api/channel-monitor/status': { status: 401, body: { success: false, message: 'Unauthorized, invalid access token' } },
    },
  })
  const invalidResult = await invalid.portal.overview()
  assert.equal(invalidResult.account.state, 'unauthorized')
  assert.equal(invalidResult.account.balance, null)
  assert.equal(invalidResult.keys.state, 'unauthorized')
  assert.equal(invalidResult.channels.authorized, false)
  assert.equal(invalidResult.channels.fallback, 'unauthorized')
})

/* ===================================================================== */
/* channels / channelDetail                                               */
/* ===================================================================== */

test('channels: authorized status maps every metric, prefers display first-token/cache values and ms timestamps', async () => {
  const { portal, calls } = setup({ routes: { 'GET /api/channel-monitor/status': { body: AUTHORIZED_CHANNELS } } })
  const result = await portal.channels()
  assert.equal(result.authorized, true)
  assert.equal(result.fallback, null)
  assert.equal(result.updatedAt, 1798617073000)
  assert.equal(result.windowStart, 1798613473000)
  assert.equal(result.bucketSeconds, 300)
  assert.deepEqual(result.counts, { operational: 1, degraded: 0, failed: 1, unknown: 0 })
  const first = result.items[0]
  assert.equal(first.id, 5)
  assert.equal(first.name, 'codex-Pro')
  assert.equal(first.nameColor, '#0FD212')
  assert.equal(first.category, 'GPT')
  assert.equal(first.status, 'operational')
  assert.equal(first.rate, 99.5)
  assert.equal(first.successCount, 199)
  assert.equal(first.failureCount, 1)
  assert.equal(first.requests, 200)
  assert.equal(first.avgDurationMs, 2500.5)
  assert.equal(first.avgFirstTokenMs, 600) // display_first_token_ms, not average_first_token_ms
  assert.equal(first.firstTokenSamples, 120)
  assert.equal(first.cacheEnabled, true)
  assert.equal(first.cacheHitRate, 20) // cache_display_rate
  assert.equal(first.cacheRawRate, 10)
  assert.equal(first.ratio, 0.5)
  assert.deepEqual(first.timeline[0], { startAt: 1798613473000, status: 'operational', rate: 100, successCount: 1, failureCount: 0 })
  assert.equal(first.timeline[1].rate, 50)
  const second = result.items[1]
  assert.equal(second.nameColor, null) // invalid CSS is dropped
  assert.equal(second.status, 'failed')
  assert.equal(second.rate, null) // no samples: null, never 0%
  assert.equal(second.requests, 0)
  assert.equal(second.avgDurationMs, null)
  assert.equal(second.cacheEnabled, false)
  assert.deepEqual(second.timeline, [])
  // Only the fixed channel-monitor path is called.
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, '/api/channel-monitor/status')
  assert.equal(calls[0].headers.authorization, `Bearer ${PAT}`)
})

test('channels: 401/403/network on the authorized call falls back to the anonymous summary without Authorization', async () => {
  for (const failure of [
    { status: 401, body: { success: false, message: 'Unauthorized, invalid access token' }, fallback: 'unauthorized' },
    { status: 403, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:read', message_params: { scope: 'api_key:read' } }, fallback: 'forbidden' },
    { status: 500, body: { success: false, message: 'boom' }, fallback: 'error' },
  ]) {
    const { portal, calls } = setup({
      routes: {
        'GET /api/channel-monitor/status': failure,
        'GET /api/channel-monitor/public-summary': { body: PUBLIC_SUMMARY },
      },
    })
    const result = await portal.channels()
    assert.equal(result.authorized, false)
    assert.equal(result.fallback, failure.fallback)
    assert.equal(result.updatedAt, 1798617100000)
    assert.equal(result.windowStart, null)
    assert.equal(result.bucketSeconds, null)
    assert.equal(result.items[0].name, 'codex-Pro')
    assert.equal(result.items[0].rate, 99.5)
    assert.equal(result.items[0].requests, null)
    assert.equal(result.items[0].avgDurationMs, null)
    assert.equal(result.items[0].avgFirstTokenMs, null)
    assert.equal(result.items[0].cacheEnabled, false)
    assert.equal(result.items[0].cacheHitRate, null)
    assert.equal(result.items[0].timeline.length, 0)
    assert.equal(result.items[1].rate, null)
    const publicCall = call(calls, 'GET', '/api/channel-monitor/public-summary')
    assert.equal(publicCall.headers.authorization, undefined)
  }
})

test('channels: no PAT skips the authorized call; public failure throws upstream', async () => {
  const noPat = setup({ routes: { 'GET /api/channel-monitor/public-summary': { body: PUBLIC_SUMMARY } }, pat: null })
  const result = await noPat.portal.channels()
  assert.equal(result.authorized, false)
  assert.equal(result.fallback, 'pat_missing')
  assert.equal(noPat.calls.length, 1)
  assert.equal(noPat.calls[0].path, '/api/channel-monitor/public-summary')

  const broken = setup({
    routes: {
      'GET /api/channel-monitor/status': { status: 500, body: { success: false } },
      'GET /api/channel-monitor/public-summary': { status: 500, body: { success: false } },
    },
  })
  await rejectsWith(broken.portal.channels(), 'upstream', error => assert.equal(error.status, 500))
})

test('channels: malformed authorized payload falls back; malformed public payload throws', async () => {
  const fallback = setup({
    routes: {
      'GET /api/channel-monitor/status': { body: { success: true, data: { items: 'nope' } } },
      'GET /api/channel-monitor/public-summary': { body: PUBLIC_SUMMARY },
    },
  })
  const result = await fallback.portal.channels()
  assert.equal(result.authorized, false)
  assert.equal(result.fallback, 'error')

  const broken = setup({
    routes: {
      'GET /api/channel-monitor/status': { body: { success: true, data: { items: 'nope' } } },
      'GET /api/channel-monitor/public-summary': { body: { success: true, data: { monitors: 'nope' } } },
    },
  })
  await rejectsWith(broken.portal.channels(), 'upstream')
})

test('channelDetail: authorized model breakdown, derived window/bucket, and permission errors', async () => {
  const { portal, calls } = setup({
    routes: {
      'GET /api/channel-monitor/status/5': {
        body: {
          success: true,
          data: {
            last_updated_at: 1798617100,
            monitor: FIRST_CHANNEL,
            models: [
              { model: 'gpt-6.3-astra', status: 'operational', success_rate: 99.9, success_count: 999, failure_count: 1, average_duration_ms: 2000, average_first_token_ms: 800, display_first_token_ms: 700, first_token_samples: 50 },
              { model: 'weird-model', status: 'something-else' },
            ],
          },
        },
      },
    },
  })
  const detail = await portal.channelDetail({ id: 5 })
  assert.equal(detail.authorized, true)
  assert.equal(detail.updatedAt, 1798617100000)
  assert.equal(detail.windowStart, 1798613473000)
  assert.equal(detail.bucketSeconds, 300)
  assert.equal(detail.channel.id, 5)
  assert.equal(detail.models.length, 2)
  assert.deepEqual(detail.models[0], {
    model: 'gpt-6.3-astra',
    status: 'operational',
    rate: 99.9,
    successCount: 999,
    failureCount: 1,
    requests: 1000,
    avgDurationMs: 2000,
    avgFirstTokenMs: 700,
    firstTokenSamples: 50,
  })
  assert.equal(detail.models[1].status, 'unknown')
  assert.equal(detail.models[1].rate, null)
  assert.equal(detail.models[1].requests, null)
  assert.equal(calls[0].headers.authorization, `Bearer ${PAT}`)
})

test('channelDetail: not found, scope, credential, missing PAT and invalid id', async () => {
  await rejectsWith(
    setup({ routes: { 'GET /api/channel-monitor/status/77': { body: { success: false, message: 'Channel monitor not found', message_key: 'Channel monitor not found' } } } }).portal.channelDetail({ id: 77 }),
    'channel_not_found',
  )
  await rejectsWith(
    setup({ routes: { 'GET /api/channel-monitor/status/5': { status: 403, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:read', message_params: { scope: 'api_key:read' } } } } }).portal.channelDetail({ id: 5 }),
    'scope_missing',
    error => assert.equal(error.scope, 'api_key:read'),
  )
  await rejectsWith(
    setup({ routes: { 'GET /api/channel-monitor/status/5': { status: 401, body: { success: false, message: 'Unauthorized' } } } }).portal.channelDetail({ id: 5 }),
    'credential_invalid',
  )
  await rejectsWith(
    setup({ pat: null, routes: {} }).portal.channelDetail({ id: 5 }),
    'pat_missing',
  )
  const invalid = setup({ routes: {} })
  await rejectsWith(invalid.portal.channelDetail({ id: 0 }), 'bad_input')
  await rejectsWith(invalid.portal.channelDetail({ id: -3 }), 'bad_input')
  await rejectsWith(invalid.portal.channelDetail({ id: 'abc' }), 'bad_input')
  assert.equal(invalid.calls.length, 0)
})

/* ===================================================================== */
/* market / modelPerformance                                              */
/* ===================================================================== */

function marketRoutes() {
  return {
    'GET /api/status': { body: STATUS_BODY },
    'GET /api/pricing': { body: MARKET_PRICING_BODY },
    'GET /api/perf-metrics/summary?hours=24': { body: PERF_SUMMARY_BODY },
  }
}

test('market: aligned USD->display prices, expressions never free, variants and fingerprints', async () => {
  const { portal, calls } = setup({ routes: marketRoutes() })
  const result = await portal.market()
  assert.equal(result.fetchedAt, NOW)
  assert.equal(result.version, 'a42d372ccf0b5dd13ecf71203521f9d2')
  assert.deepEqual(result.currency, { code: 'CNY', symbol: '¥', quotaPerUnit: 500000, usdExchangeRate: 7, usdToDisplayRate: 7, price: 1 })
  assert.deepEqual(result.endpoints, {
    openai: { path: '/v1/chat/completions', method: 'POST' },
    'image-generation': { path: '/v1/images/generations', method: 'POST' },
  })
  assert.deepEqual(result.order, { recommended: ['glm-plain'], requests: ['gpt-request', 'glm-plain'], tokens: ['glm-plain'] })
  assert.deepEqual(result.autoGroups, [])
  assert.deepEqual(result.vendors, [
    { id: 3, name: 'Google', icon: 'Gemini.Color' },
    { id: 6, name: 'Vivgrid', icon: '' },
  ])
  assert.deepEqual(result.groups.map(group => [group.name, group.ratio, group.models]), [
    ['codex-Pro', 0.5, 1],
    ['Grok', 0.2, 5],
    ['视频专用', 1, 2],
  ])

  const byName = Object.fromEntries(result.models.map(model => [model.name, model]))

  // glm-plain: 1e6 * 12 * 0.5 / 500000 * 7 = 84 CNY / 1M input (model_ratio*2*ratio*rate).
  const plain = byName['glm-plain']
  assert.equal(plain.billing.category, 'token')
  assert.equal(plain.billing.dynamic, false)
  assert.equal(plain.billing.unconfigured, false)
  assert.deepEqual(plain.pricesByGroup['codex-Pro'], { kind: 'perMillion', input: 84, output: 420, cacheHit: 21, cacheWrite: null, image: null, audioInput: null, audioOutput: null })
  assert.deepEqual(plain.pricesByGroup.Grok, { kind: 'perMillion', input: 33.6, output: 168, cacheHit: 8.4, cacheWrite: null, image: null, audioInput: null, audioOutput: null })
  assert.deepEqual(plain.tags, ['Reasoning', 'Tools'])
  assert.deepEqual(plain.vendor, { id: 6, name: 'Vivgrid', icon: '' })
  assert.deepEqual(plain.endpoints, ['openai'])
  assert.match(plain.rulesFingerprint, /^[0-9a-f]{32}$/)
  assert.equal(plain.rulesFingerprint, plain.billing.fingerprint)

  // gpt-request (quota_type 1): 0.15 USD * 0.2 ratio * 7 = 0.21 CNY per call.
  assert.deepEqual(byName['gpt-request'].pricesByGroup.Grok, { kind: 'perCall', perCall: 0.21 })
  assert.equal(byName['gpt-request'].billing.category, 'request')

  // Preserve each branch instead of presenting the model_price placeholder.
  const dynamic = byName['grok-dynamic']
  assert.equal(dynamic.billing.category, 'dynamic')
  assert.equal(dynamic.billing.dynamic, true)
  assert.equal(dynamic.billing.ordinaryPricing, true)
  assert.deepEqual(dynamic.pricesByGroup.Grok, { kind: 'expression', tiers: [
    { label: '默认', condition: 'len < 200000', kind: 'perMillion', input: 2.8, output: 8.4 },
    { label: '原价', condition: '其他', kind: 'perMillion', input: 5.6, output: 16.8 },
  ] })
  assert.equal(dynamic.basePrice.tiers[0].input, 14)

  // Task with variants: expression, variant registry kept, fingerprint stable for display-only edits.
  const task = byName['seedance-task']
  assert.equal(task.billing.category, 'task')
  assert.equal(task.billing.taskUsage, true)
  assert.equal(task.billing.dynamic, true)
  assert.equal(task.billing.unconfigured, false)
  assert.deepEqual(task.pricesByGroup['视频专用'], { kind: 'expression' })
  assert.deepEqual(task.variants.map(variant => variant.pluginKey), ['sd25_video', 'alibaba'])
  assert.equal(task.variants[0].pluginName, 'SD2.5')
  assert.equal(task.variants[0].usageSchema.seconds.unit, 'second')
  assert.equal(task.variants[0].usageSchema.seconds.description.en, 'Duration')
  assert.deepEqual(task.usageSchema.resolution.enum, ['480p', '1080p'])
  assert.equal(task.usageSchema.resolution.description.zh, '分辨率')
  assert.equal('billing_usage_examples' in task.variants[0], false)
  assert.equal('icon' in task.variants[0], false)

  // Unconfigured task: never free; ratio-zero plain model: unknown, not 0.
  const unconfigured = byName['task-unconfigured']
  assert.equal(unconfigured.billing.unconfigured, true)
  assert.equal(unconfigured.billing.taskUsage, true)
  assert.equal(unconfigured.billing.category, 'task')
  assert.deepEqual(unconfigured.pricesByGroup['视频专用'], { kind: 'unconfigured' })
  assert.deepEqual(byName['ratio-zero'].pricesByGroup.Grok, { kind: 'unknown' })

  // Missing group ratio -> unknown while the known group still prices.
  assert.deepEqual(byName['missing-ratio-group'].pricesByGroup, {
    Grok: { kind: 'perMillion', input: 2.8, output: 5.6, cacheHit: null, cacheWrite: null, image: null, audioInput: null, audioOutput: null },
    未配置组: { kind: 'unknown' },
  })

  // Performance merged by model name; unknown models dropped.
  assert.equal(result.performance.available, true)
  assert.equal(result.performance.hours, 24)
  assert.equal(result.performance.windowStart, 1798610400000)
  assert.equal(result.performance.windowEnd, 1798696800000)
  assert.deepEqual(result.performance.summary, { avgLatencyMs: 1200, successRate: 99.5, avgTps: 42.5 })
  assert.deepEqual(plain.performance, {
    avgLatencyMs: 900,
    successRate: 99.8,
    avgTps: 60.2,
    series: [{ at: 1798610400000, successRate: 100 }, { at: 1798614000000, successRate: 99.5 }],
  })
  assert.equal(byName['gpt-request'].performance, null)

  // All three market reads are anonymous.
  for (const entry of calls) assert.equal(entry.headers.authorization, undefined)
})

test('market: performance failure degrades only the performance section', async () => {
  const routes = marketRoutes()
  routes['GET /api/perf-metrics/summary?hours=24'] = { status: 500, body: { success: false } }
  const { portal } = setup({ routes })
  const result = await portal.market()
  assert.equal(result.models.length, 7)
  assert.equal(result.performance.available, false)
  assert.equal(result.performance.code, 'upstream')
  assert.equal(result.performance.summary, null)
  assert.equal(result.performance.windowStart, null)
  for (const model of result.models) assert.equal(model.performance, null)
})

test('market: when pricing requires login it retries with the PAT; without one it refuses clearly', async () => {
  const authed = setup({
    routes: {
      'GET /api/status': { body: STATUS_BODY },
      'GET /api/pricing': ({ init }) => (init.headers.authorization === `Bearer ${PAT}` ? { body: MARKET_PRICING_BODY } : { status: 401, body: { success: false, message: 'Unauthorized, invalid access token' } }),
      'GET /api/perf-metrics/summary?hours=24': ({ init }) => (init.headers.authorization === `Bearer ${PAT}` ? { body: PERF_SUMMARY_BODY } : { status: 401, body: { success: false } }),
    },
  })
  const result = await authed.portal.market()
  assert.equal(result.models.length, 7)
  assert.equal(result.performance.available, true)
  assert.equal(call(authed.calls, 'GET', '/api/pricing').headers.authorization, undefined)
  assert.equal(authed.calls.filter(entry => entry.path === '/api/pricing' && entry.headers.authorization === `Bearer ${PAT}`).length, 1)

  const anonymous = setup({
    pat: null,
    routes: {
      'GET /api/status': { body: STATUS_BODY },
      'GET /api/pricing': { status: 401, body: { success: false, message: 'Unauthorized' } },
    },
  })
  await rejectsWith(anonymous.portal.market(), 'forbidden', error => assert.match(error.message, /需要账号授权/))
})

test('market: malformed pricing payload is refused', async () => {
  const { portal } = setup({
    routes: {
      ...marketRoutes(),
      'GET /api/pricing': { body: { success: true, data: { not: 'an array' } } },
    },
  })
  await rejectsWith(portal.market(), 'upstream')
})

test('variants fingerprint: label/description edits do not change it; rule edits do', async () => {
  const { portal } = setup({ routes: marketRoutes() })
  const base = await portal.market()
  const taskModel = base.models.find(model => model.name === 'seedance-task')
  const fingerprint = taskModel.rulesFingerprint

  const clone = structuredClone(MARKET_PRICING_BODY)
  const row = clone.data.find(item => item.model_name === 'seedance-task')
  row.billing_plugin_variants[0].plugin_name = 'Renamed plugin'
  row.billing_plugin_variants[0].icon = 'text:Y'
  row.billing_plugin_variants[0].billing_usage_schema.seconds.description = { en: 'Different label' }
  row.billing_usage_schema.resolution.description = { en: 'Label only' }
  row.description = 'changed display copy'
  row.tags = 'Other'
  const relabeled = setup({ routes: { ...marketRoutes(), 'GET /api/pricing': { body: clone } } })
  const afterLabel = (await relabeled.portal.market()).models.find(model => model.name === 'seedance-task')
  assert.equal(afterLabel.rulesFingerprint, fingerprint)

  const changedExpr = structuredClone(MARKET_PRICING_BODY)
  changedExpr.data.find(item => item.model_name === 'seedance-task').billing_plugin_variants[0].billing_expr = 'u("seconds") * 0.55'
  const exprChanged = setup({ routes: { ...marketRoutes(), 'GET /api/pricing': { body: changedExpr } } })
  const afterExpr = (await exprChanged.portal.market()).models.find(model => model.name === 'seedance-task')
  assert.notEqual(afterExpr.rulesFingerprint, fingerprint)

  const changedSchema = structuredClone(MARKET_PRICING_BODY)
  changedSchema.data.find(item => item.model_name === 'seedance-task').billing_usage_schema.seconds.unit = 'minute'
  const schemaChanged = setup({ routes: { ...marketRoutes(), 'GET /api/pricing': { body: changedSchema } } })
  const afterSchema = (await schemaChanged.portal.market()).models.find(model => model.name === 'seedance-task')
  assert.notEqual(afterSchema.rulesFingerprint, fingerprint)

  const changedVariant = structuredClone(MARKET_PRICING_BODY)
  changedVariant.data.find(item => item.model_name === 'seedance-task').billing_plugin_variants.pop()
  const variantChanged = setup({ routes: { ...marketRoutes(), 'GET /api/pricing': { body: changedVariant } } })
  const afterVariant = (await variantChanged.portal.market()).models.find(model => model.name === 'seedance-task')
  assert.notEqual(afterVariant.rulesFingerprint, fingerprint)
})

test('modelPerformance: hourly detail, groups, and degraded failure shape', async () => {
  const { portal, calls } = setup({
    routes: {
      'GET /api/perf-metrics?model=glm-plain&hours=24': { body: PERF_DETAIL_BODY },
    },
  })
  const detail = await portal.modelPerformance({ model: 'glm-plain' })
  assert.equal(detail.available, true)
  assert.equal(detail.hours, 24)
  assert.equal(detail.model, 'glm-plain')
  assert.equal(detail.seriesSchema, 'hourly')
  assert.equal(detail.windowStart, 1798610400000)
  assert.deepEqual(detail.summary, { avgLatencyMs: 1100, successRate: 99.7, avgTps: 55.5 })
  assert.deepEqual(detail.series[0], { at: 1798610400000, avgTtftMs: 420, avgLatencyMs: 1100, successRate: 100, avgTps: 60 })
  assert.equal(detail.groups[0].group, 'codex-Pro')
  assert.equal(detail.groups[0].series.length, 1)
  // The model name is URL-encoded into the fixed perf-metrics path; anonymous first.
  assert.equal(calls[0].headers.authorization, undefined)
  const missing = await portal.modelPerformance({ model: 'org/model:tag' })
  assert.equal(missing.available, false)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].search, '?model=org%2Fmodel%3Atag&hours=24')

  const unusual = structuredClone(PERF_DETAIL_BODY)
  unusual.data.series[0].success_rate = -1
  unusual.data.series[1].success_rate = 0
  unusual.data.groups[0].avg_ttft_ms = -10
  unusual.data.summary.avg_tps = '30'
  const metrics = setup({ routes: { 'GET /api/perf-metrics': { body: unusual } } })
  const sanitized = await metrics.portal.modelPerformance({ model: 'glm-plain' })
  assert.deepEqual(sanitized.series.map(point => point.successRate), [null, 0])
  assert.equal(sanitized.groups[0].avgTtftMs, null)
  assert.equal(sanitized.summary.avgTps, null)
  assert.equal((await metrics.portal.modelPerformance({ model: 'different' })).available, false)

  await rejectsWith(portal.modelPerformance({ model: '   ' }), 'bad_input')
  await rejectsWith(portal.modelPerformance({ model: 'x', hours: 0 }), 'bad_input')
  await rejectsWith(portal.modelPerformance({ model: 'x', hours: 721 }), 'bad_input')
  await rejectsWith(portal.modelPerformance({ model: 'x', hours: 1.5 }), 'bad_input')

  const failing = setup({
    routes: { 'GET /api/perf-metrics?model=glm-plain&hours=24': { status: 503, body: { success: false } } },
  })
  const degraded = await failing.portal.modelPerformance({ model: 'glm-plain' })
  assert.deepEqual(degraded, {
    available: false,
    hours: 24,
    model: 'glm-plain',
    code: 'upstream',
    seriesSchema: '',
    summary: null,
    windowStart: null,
    windowEnd: null,
    series: [],
    groups: [],
  })
})

/* ===================================================================== */
/* personalChanges                                                        */
/* ===================================================================== */

test('personalChanges: verified identity hash, ETag/304, rule-only variants and fingerprint', async () => {
  const rows = MARKET_PRICING_BODY.data.filter(row => row.model_name === 'glm-plain' || row.model_name === 'seedance-task')
  const { portal, calls } = setup({
    routes: {
      'GET /api/pricing?view=changes': ({ init }) => {
        if (init.headers['if-none-match'] === '"etag-1"') return respond(304, null, { etag: '"etag-1"' })
        return respond(200, { success: true, viewer_id: 42, group_ratio: { 'codex-Pro': 0.5, Grok: 0.2, 视频专用: 1 }, data: rows }, { etag: '"etag-1"' })
      },
    },
  })
  const fresh = await portal.personalChanges()
  assert.equal(fresh.notModified, false)
  assert.equal(fresh.verified, true)
  assert.equal(fresh.accountKey, accountKeyFor(ORIGIN, 42))
  assert.notEqual(fresh.accountKey, '42')
  assert.equal(fresh.etag, '"etag-1"')
  assert.deepEqual(fresh.groupRatio, { 'codex-Pro': 0.5, Grok: 0.2, 视频专用: 1 })
  assert.equal(fresh.rows.length, 2)
  const plain = fresh.rows.find(row => row.model === 'glm-plain')
  const task = fresh.rows.find(row => row.model === 'seedance-task')
  assert.equal(plain.rulesFingerprint.length, 32)
  assert.equal(plain.variants.length, 0)
  assert.equal(task.billing.category, 'task')
  assert.deepEqual(task.variants.map(variant => variant.pluginKey), ['alibaba', 'sd25_video'])
  // Change rows keep only rule fields of a variant, never its display metadata.
  for (const variant of task.variants) {
    assert.deepEqual(Object.keys(variant).sort(), ['billingExpr', 'billingMode', 'pluginKey', 'usageSchema'])
  }
  assert.equal(JSON.stringify(fresh).includes('viewer_id'), false)
  assert.equal(JSON.stringify(fresh).includes('SD2.5'), false)
  assert.equal(calls[0].headers.authorization, `Bearer ${PAT}`)
  assert.equal(calls[0].headers['if-none-match'], undefined)

  const cached = await portal.personalChanges({ etag: '"etag-1"' })
  assert.deepEqual(cached, { notModified: true, etag: '"etag-1"' })
  assert.equal(calls[1].headers['if-none-match'], '"etag-1"')
})

test('personalChanges: missing viewer identity, malformed data and rejected PAT', async () => {
  const noViewer = setup({
    routes: { 'GET /api/pricing?view=changes': { body: { success: true, group_ratio: {}, data: [] } } },
  })
  await rejectsWith(noViewer.portal.personalChanges(), 'upstream', error => assert.match(error.message, /未能确认账号身份/))

  const badRows = setup({
    routes: { 'GET /api/pricing?view=changes': { body: { success: true, viewer_id: 42, group_ratio: {}, data: 'nope' } } },
  })
  await rejectsWith(badRows.portal.personalChanges(), 'upstream')

  const rejected = setup({
    routes: { 'GET /api/pricing?view=changes': { status: 401, body: null } },
  })
  await rejectsWith(rejected.portal.personalChanges(), 'credential_invalid')

  const malformedEtag = setup({
    routes: { 'GET /api/pricing?view=changes': { body: { success: true, viewer_id: 1, group_ratio: {}, data: [] } } },
  })
  await malformedEtag.portal.personalChanges({ etag: 'bad\r\nheader' })
  assert.equal(malformedEtag.calls[0].headers['if-none-match'], undefined)
})

/* ===================================================================== */
/* keyDetail / keys                                                       */
/* ===================================================================== */

test('keyDetail: flat camelCase fields, ms expiry, options, and no secret/identity leakage', async () => {
  const { portal, calls } = setup({
    routes: {
      'GET /api/token/11': { body: tokenBody() },
      'GET /api/pricing': { body: MANAGE_PRICING_BODY },
      'GET /api/token/auto-groups': { body: TOKEN_AUTO_GROUPS_BODY },
    },
  })
  const detail = await portal.keyDetail({ id: 11 })
  assert.equal(detail.id, 11)
  assert.equal(detail.name, '日常开发')
  assert.equal(detail.group, 'codex-Pro')
  assert.deepEqual(detail.autoGroups, [])
  assert.equal(detail.crossGroupRetry, false)
  assert.equal(detail.status, 'enabled')
  assert.equal(detail.unlimitedQuota, false)
  assert.equal(detail.remainQuota, 500000)
  assert.equal(detail.usedQuota, 100)
  assert.equal(detail.todayQuota, 5)
  assert.equal(detail.modelLimitsEnabled, true)
  assert.deepEqual(detail.modelLimits, ['gpt-6.3-astra', 'deepseek-v4.1-flash'])
  assert.deepEqual(detail.allowIps, ['1.2.3.4', '2001:db8::1'])
  assert.equal(detail.allowUserQuotaQuery, true)
  assert.equal(detail.expiresAt, 1800000000000)
  assert.equal(detail.createdAt, 1798600000000)
  assert.equal(detail.accessedAt, 1798610000000)
  assert.deepEqual(detail.groupOptions, [
    { name: 'codex-Pro', description: '不降智', ratio: 0.13 },
    { name: '生图专用', description: '', ratio: 0.1 },
    { name: '自动组A', description: '自动组说明', ratio: 0.5 },
  ])
  assert.deepEqual(detail.autoGroupOptions, { available: ['自动组A', '自动组B'], maxCount: 2 })
  const serialized = JSON.stringify(detail)
  for (const secret of ['sk-masked-secret', 'user_id', '"key"', 'allow_ips', 'private@']) {
    assert.equal(serialized.includes(secret), false, `leaked ${secret}`)
  }
  assert.equal(calls.length, 3)
})

test('keyDetail: never-expire is null; option lookups are optional; not found and invalid id', async () => {
  const never = setup({
    routes: {
      'GET /api/token/12': { body: tokenBody({ id: 12, expired_time: -1, auto_groups: null }) },
      'GET /api/pricing': { status: 500, body: { success: false } },
      'GET /api/token/auto-groups': { body: TOKEN_AUTO_GROUPS_BODY },
    },
  })
  const detail = await never.portal.keyDetail({ id: 12 })
  assert.equal(detail.expiresAt, null)
  assert.deepEqual(detail.autoGroups, [])
  assert.equal(detail.groupOptions, null)
  assert.deepEqual(detail.autoGroupOptions, { available: ['自动组A', '自动组B'], maxCount: 2 })

  const notFound = setup({
    routes: {
      'GET /api/token/99': { body: { success: false, message: 'record not found' } },
      'GET /api/pricing': { body: MANAGE_PRICING_BODY },
      'GET /api/token/auto-groups': { body: TOKEN_AUTO_GROUPS_BODY },
    },
  })
  await rejectsWith(notFound.portal.keyDetail({ id: 99 }), 'key_not_found')

  const invalid = setup({ routes: {} })
  await rejectsWith(invalid.portal.keyDetail({ id: 'x' }), 'bad_input')
  assert.equal(invalid.calls.length, 0)
})

test('keys: strict pagination across pages; incomplete envelopes are refused', async () => {
  const paged = setup({
    routes: {
      'GET /api/token/?p=1&size=100': { body: { success: true, data: { page: 1, page_size: 100, total: 2, items: [rawToken({ id: 2, name: 'B' })] } } },
      'GET /api/token/?p=2&size=100': { body: { success: true, data: { page: 2, page_size: 100, total: 2, items: [rawToken({ id: 1, name: 'A' })] } } },
    },
  })
  const result = await paged.portal.keys()
  assert.equal(result.total, 2)
  assert.deepEqual(result.keys.map(key => key.id), [2, 1])
  assert.equal(result.fetchedAt, NOW)
  assert.equal(paged.calls.length, 2)
  assert.equal(JSON.stringify(result).includes('sk-masked'), false)

  for (const [label, routes] of Object.entries({
    'missing total': { 'GET /api/token/?p=1&size=100': { body: { success: true, data: { page: 1, items: [rawToken()] } } } },
    'wrong page': { 'GET /api/token/?p=1&size=100': { body: { success: true, data: { page: 2, page_size: 100, total: 1, items: [rawToken()] } } } },
    'empty page before total': { 'GET /api/token/?p=1&size=100': { body: { success: true, data: { page: 1, page_size: 100, total: 1, items: [] } } } },
    'row without id': { 'GET /api/token/?p=1&size=100': { body: { success: true, data: { page: 1, page_size: 100, total: 1, items: [{ name: 'bad' }] } } } },
    'duplicate across pages': {
      'GET /api/token/?p=1&size=100': { body: { success: true, data: { page: 1, page_size: 100, total: 2, items: [rawToken({ id: 1 })] } } },
      'GET /api/token/?p=2&size=100': { body: { success: true, data: { page: 2, page_size: 100, total: 2, items: [rawToken({ id: 1 })] } } },
    },
    'total changed between pages': {
      'GET /api/token/?p=1&size=100': { body: { success: true, data: { page: 1, page_size: 100, total: 2, items: [rawToken({ id: 1 })] } } },
      'GET /api/token/?p=2&size=100': { body: { success: true, data: { page: 2, page_size: 100, total: 3, items: [rawToken({ id: 2 })] } } },
    },
  })) {
    const broken = setup({ routes })
    await rejectsWith(broken.portal.keys(), 'incomplete', error => assert.ok(error.message.length > 0, label))
  }
})

/* ===================================================================== */
/* createKey                                                              */
/* ===================================================================== */

function createRoutes({ post, pricing = MANAGE_PRICING_BODY, maxCount = 2 } = {}) {
  return {
    'GET /api/pricing': { body: pricing },
    'GET /api/token/auto-groups': { body: { success: true, data: { groups: ['自动组A', '自动组B'], max_count: maxCount } } },
    'POST /api/token/': post ?? { body: { success: true, message: '' } },
  }
}

test('createKey: fixed group payload is exact, preflighted and returns no id', async () => {
  const { portal, calls } = setup({ routes: createRoutes() })
  const result = await portal.createKey({
    name: '  新 Key  ',
    group: 'codex-Pro',
    unlimitedQuota: false,
    remainQuota: 500000,
    expiresAt: 1800000000000,
    modelLimitsEnabled: true,
    modelLimits: 'gpt-6.3-astra, deepseek-v4.1-flash',
    allowIps: ['1.2.3.4', '5.6.7.8'],
    autoGroups: ['ignored-for-fixed-group'],
    crossGroupRetry: true,
    allowUserQuotaQuery: false,
  })
  assert.deepEqual(result, { created: true, name: '新 Key' })
  const pricingCall = call(calls, 'GET', '/api/pricing')
  assert.equal(pricingCall.headers.authorization, `Bearer ${PAT}`)
  const post = call(calls, 'POST', '/api/token/')
  assert.deepEqual(post.body, {
    name: '新 Key',
    group: 'codex-Pro',
    expired_time: 1800000000,
    remain_quota: 500000,
    unlimited_quota: false,
    model_limits_enabled: true,
    model_limits: 'gpt-6.3-astra,deepseek-v4.1-flash',
    allow_ips: '1.2.3.4\n5.6.7.8',
    cross_group_retry: false,
    auto_groups: [],
    allow_user_quota_query: false,
  })
  assert.equal(Object.hasOwn(post.body, 'id'), false)
  assert.equal(Object.hasOwn(post.body, 'status'), false)
  assert.equal(calls.filter(entry => entry.method === 'POST').length, 1)
})

test('createKey: defaults, inherit group (empty) skips pricing preflight', async () => {
  const { portal, calls } = setup({ routes: createRoutes() })
  const result = await portal.createKey({ name: '轻量', group: '' })
  assert.deepEqual(result, { created: true, name: '轻量' })
  assert.equal(call(calls, 'GET', '/api/pricing'), undefined)
  const post = call(calls, 'POST', '/api/token/')
  assert.deepEqual(post.body, {
    name: '轻量',
    group: '',
    expired_time: -1,
    remain_quota: 0,
    unlimited_quota: false,
    model_limits_enabled: false,
    model_limits: '',
    allow_ips: '',
    cross_group_retry: false,
    auto_groups: [],
    allow_user_quota_query: true,
  })

  const omitted = setup({ routes: createRoutes() })
  await omitted.portal.createKey({ name: '省略分组' })
  assert.equal(call(omitted.calls, 'POST', '/api/token/').body.group, '')
})

test('createKey: input validation happens before any network call', async () => {
  const cases = [
    [{ name: '   ', group: 'codex-Pro' }, /请填写 Key 名称/],
    [{ group: 'codex-Pro' }, /请填写 Key 名称/],
    [{ name: 'sk-abcdef', group: 'codex-Pro' }, /不要粘贴密钥/],
    [{ name: 'nap_abcdef', group: 'codex-Pro' }, /不要粘贴密钥/],
    [{ name: 'ab\ncd', group: 'codex-Pro' }, /控制字符/],
    [{ name: '汉'.repeat(17), group: 'codex-Pro' }, /过长/], // 51 UTF-8 bytes
    [{ name: 'x', group: 'codex-Pro', remainQuota: -1 }, /额度/],
    [{ name: 'x', group: 'codex-Pro', remainQuota: 1.5 }, /额度/],
    [{ name: 'x', group: 'codex-Pro', remainQuota: 'abc' }, /额度/],
    [{ name: 'x', group: 'codex-Pro', expiresAt: 1800000000 }, /毫秒/],
    [{ name: 'x', group: 'codex-Pro', expiresAt: -5 }, /有效期/],
    [{ name: 'x', group: 'codex-Pro', expiresAt: 'soon' }, /有效期/],
    [{ name: 'x', group: 'codex-Pro', unlimitedQuota: 'yes' }, /布尔/],
    [{ name: 'x', group: 'codex-Pro', modelLimits: [1] }, /模型限制/],
    [{ name: 'x', group: 'codex-Pro', allowIps: { a: 1 } }, /IP 白名单/],
    [{ name: 'x', group: 5 }, /分组/],
  ]
  for (const [input, pattern] of cases) {
    const { portal, calls } = setup({ routes: createRoutes() })
    await rejectsWith(portal.createKey(input), 'bad_input', error => assert.match(error.message, pattern))
    assert.equal(calls.length, 0, `unexpected request for ${JSON.stringify(input)}`)
  }
  const notObject = setup({ routes: createRoutes() })
  await rejectsWith(notObject.portal.createKey(null), 'bad_input')
  await rejectsWith(notObject.portal.createKey('name'), 'bad_input')
  assert.equal(notObject.calls.length, 0)
})

test('createKey: fixed group must be in the account usable groups', async () => {
  const { portal, calls } = setup({ routes: createRoutes() })
  await rejectsWith(portal.createKey({ name: 'x', group: '不存在的组' }), 'bad_input', error => assert.match(error.message, /分组不可用/))
  assert.equal(calls.filter(entry => entry.method === 'POST').length, 0)
})

test('createKey: auto group — empty list inherits the global Auto list (allowed), non-empty must be selectable and within max_count', async () => {
  const inherit = setup({ routes: createRoutes({ pricing: { ...MANAGE_PRICING_BODY, auto_groups: ['自动组A'] } }) })
  const inherited = await inherit.portal.createKey({ name: '自动继承', group: 'auto', autoGroups: [], crossGroupRetry: true })
  assert.deepEqual(inherited, { created: true, name: '自动继承' })
  const inheritPost = call(inherit.calls, 'POST', '/api/token/')
  assert.equal(inheritPost.body.group, 'auto')
  assert.deepEqual(inheritPost.body.auto_groups, [])
  assert.equal(inheritPost.body.cross_group_retry, true)
  // max_count is only consulted for a non-empty explicit list.
  assert.equal(call(inherit.calls, 'GET', '/api/token/auto-groups'), undefined)

  const explicit = setup({ routes: createRoutes() })
  await explicit.portal.createKey({ name: '显式自动', group: 'auto', autoGroups: ['自动组A', '自动组A'], crossGroupRetry: false })
  const explicitPost = call(explicit.calls, 'POST', '/api/token/')
  assert.deepEqual(explicitPost.body.auto_groups, ['自动组A'])
  assert.equal(explicitPost.body.cross_group_retry, false)
  assert.ok(call(explicit.calls, 'GET', '/api/token/auto-groups'))

  const overLimit = setup({ routes: createRoutes({ maxCount: 1 }) })
  await rejectsWith(overLimit.portal.createKey({ name: '超限', group: 'auto', autoGroups: ['自动组A', 'codex-Pro'] }), 'bad_input', error => assert.match(error.message, /最多选择 1 个/))
  assert.equal(overLimit.calls.filter(entry => entry.method === 'POST').length, 0)

  const notAllowed = setup({ routes: createRoutes() })
  await rejectsWith(notAllowed.portal.createKey({ name: '无数组', group: 'auto', autoGroups: ['自动组Z'] }), 'bad_input', error => assert.match(error.message, /自动分组不可用/))

  const noGlobal = setup({ routes: createRoutes({ pricing: { ...MANAGE_PRICING_BODY, auto_groups: [] } }) })
  await rejectsWith(noGlobal.portal.createKey({ name: '空继承', group: 'auto', autoGroups: [] }), 'bad_input', error => assert.match(error.message, /没有可用的自动分组/))
})

test('createKey: upstream business refusal is surfaced with its reason, never reported as created', async () => {
  const { portal } = setup({
    routes: createRoutes({
      post: { body: { success: false, message: 'Maximum number of tokens reached (10)', message_key: 'Maximum number of tokens reached ({{max}})' } },
    }),
  })
  await rejectsWith(portal.createKey({ name: 'x', group: 'codex-Pro' }), 'upstream', error => {
    assert.match(error.message, /Maximum number of tokens reached/)
    assert.equal(error.reason, 'Maximum number of tokens reached (10)')
    assert.ok(error.reasonKey)
  })
})

/* ===================================================================== */
/* editKey                                                                */
/* ===================================================================== */

const EDIT_TOKEN = rawToken({ id: 21, name: '日常开发', group: 'codex-Pro', expired_time: 1800000000, remain_quota: 1000 })

test('editKey: rename preserves every unlisted field through a full PUT without status', async () => {
  const { portal, calls } = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'PUT /api/token/': { body: tokenBody({ ...EDIT_TOKEN, name: '新名称' }) },
    },
  })
  const result = await portal.editKey({ id: 21, name: '  新名称  ' })
  assert.equal(result.updated, true)
  assert.equal(result.key.name, '新名称')
  assert.equal(result.key.group, 'codex-Pro')
  assert.equal(call(calls, 'GET', '/api/pricing'), undefined) // unchanged group is not re-validated
  const put = call(calls, 'PUT', '/api/token/')
  assert.deepEqual(put.body, {
    id: 21,
    name: '新名称',
    group: 'codex-Pro',
    expired_time: 1800000000,
    remain_quota: 1000,
    unlimited_quota: false,
    model_limits_enabled: true,
    model_limits: EDIT_TOKEN.model_limits,
    allow_ips: '1.2.3.4\n2001:db8::1',
    allow_user_quota_query: true,
    cross_group_retry: false,
  })
  assert.equal(Object.hasOwn(put.body, 'status'), false)
  assert.equal(Object.hasOwn(put.body, 'auto_groups'), false)
  assert.equal(JSON.stringify(result).includes('sk-masked'), false)
})

test('editKey: group-only change uses PUT /api/token/:id/group and server-validated selection', async () => {
  const { portal, calls } = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'GET /api/pricing': { body: MANAGE_PRICING_BODY },
      'PUT /api/token/21/group': { body: tokenBody({ ...EDIT_TOKEN, group: '生图专用' }) },
    },
  })
  const result = await portal.editKey({ id: 21, group: '生图专用' })
  assert.equal(result.updated, true)
  assert.equal(result.key.group, '生图专用')
  const put = call(calls, 'PUT', '/api/token/21/group')
  assert.deepEqual(put.body, { group: '生图专用' })
  assert.equal(call(calls, 'PUT', '/api/token/'), undefined)
  assert.equal(call(calls, 'GET', '/api/pricing').headers.authorization, `Bearer ${PAT}`)
})

test('editKey: switching to auto sends the explicit snapshot; switching without autoGroups inherits the global list', async () => {
  const explicit = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'GET /api/pricing': { body: MANAGE_PRICING_BODY },
      'GET /api/token/auto-groups': { body: TOKEN_AUTO_GROUPS_BODY },
      'PUT /api/token/21/group': { body: tokenBody({ ...EDIT_TOKEN, group: 'auto', auto_groups: ['自动组A'], cross_group_retry: true }) },
    },
  })
  const result = await explicit.portal.editKey({ id: 21, group: 'auto', autoGroups: ['自动组A'], crossGroupRetry: true })
  assert.equal(result.updated, true)
  assert.deepEqual(result.key.autoGroups, ['自动组A'])
  assert.equal(result.key.crossGroupRetry, true)
  assert.deepEqual(call(explicit.calls, 'PUT', '/api/token/21/group').body, {
    group: 'auto',
    auto_groups: ['自动组A'],
    cross_group_retry: true,
  })

  const inherit = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'GET /api/pricing': { body: MANAGE_PRICING_BODY },
      'PUT /api/token/21/group': { body: tokenBody({ ...EDIT_TOKEN, group: 'auto', auto_groups: [] }) },
    },
  })
  const inherited = await inherit.portal.editKey({ id: 21, group: 'auto' })
  assert.equal(inherited.updated, true)
  assert.deepEqual(call(inherit.calls, 'PUT', '/api/token/21/group').body, {
    group: 'auto',
    auto_groups: [],
    cross_group_retry: false,
  })
  assert.equal(call(inherit.calls, 'GET', '/api/token/auto-groups'), undefined)

  const emptyAllowed = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody({ ...EDIT_TOKEN, group: 'auto', auto_groups: ['自动组A'], cross_group_retry: false }) },
      'PUT /api/token/21/group': { body: tokenBody({ ...EDIT_TOKEN, group: 'auto', auto_groups: ['自动组A'], cross_group_retry: true }) },
    },
  })
  const toggled = await emptyAllowed.portal.editKey({ id: 21, crossGroupRetry: true })
  assert.equal(toggled.updated, true)
  // Only crossGroupRetry changed: no pricing/max-count preflight is repeated.
  assert.equal(call(emptyAllowed.calls, 'GET', '/api/pricing'), undefined)
  assert.deepEqual(call(emptyAllowed.calls, 'PUT', '/api/token/21/group').body, {
    group: 'auto',
    auto_groups: ['自动组A'],
    cross_group_retry: true,
  })
})

test('editKey: expiry/quota conversion and full-PUT auto validation', async () => {
  const { portal, calls } = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'PUT /api/token/': { body: tokenBody({ ...EDIT_TOKEN, expired_time: -1, remain_quota: 2500 }) },
    },
  })
  const result = await portal.editKey({ id: 21, expiresAt: null, remainQuota: 2500 })
  assert.equal(result.updated, true)
  const put = call(calls, 'PUT', '/api/token/')
  assert.equal(put.body.expired_time, -1)
  assert.equal(put.body.remain_quota, 2500)
  assert.equal(put.body.name, '日常开发')
  assert.equal(put.body.group, 'codex-Pro')

  const future = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'PUT /api/token/': { body: tokenBody({ ...EDIT_TOKEN, expired_time: 1900000000 }) },
    },
  })
  await future.portal.editKey({ id: 21, expiresAt: 1900000000000 })
  assert.equal(call(future.calls, 'PUT', '/api/token/').body.expired_time, 1900000000)

  const autoWithName = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'GET /api/pricing': { body: MANAGE_PRICING_BODY },
      'GET /api/token/auto-groups': { body: TOKEN_AUTO_GROUPS_BODY },
      'PUT /api/token/': { body: tokenBody({ ...EDIT_TOKEN, name: '改名并自动', group: 'auto', auto_groups: ['自动组A'] }) },
    },
  })
  const renamed = await autoWithName.portal.editKey({ id: 21, name: '改名并自动', group: 'auto', autoGroups: ['自动组A'] })
  assert.equal(renamed.updated, true)
  const putAuto = call(autoWithName.calls, 'PUT', '/api/token/')
  assert.equal(putAuto.body.group, 'auto')
  assert.deepEqual(putAuto.body.auto_groups, ['自动组A'])
  assert.equal(call(autoWithName.calls, 'PUT', '/api/token/21/group'), undefined)
  // Full PUT keeps the rest of the row intact while switching group.
  assert.equal(putAuto.body.model_limits, EDIT_TOKEN.model_limits)
  assert.equal(putAuto.body.expired_time, 1800000000)
})

test('editKey: invalid patches, not found, upstream refusal and refresh-required after missing response data', async () => {
  const none = setup({ routes: { 'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) } } })
  await rejectsWith(none.portal.editKey({ id: 21 }), 'bad_input')
  await rejectsWith(none.portal.editKey({ id: 21, unknownField: 1 }), 'bad_input')
  await rejectsWith(none.portal.editKey({ id: 0, name: 'x' }), 'bad_input')
  assert.equal(none.calls.length, 0)

  const missing = setup({
    routes: {
      'GET /api/token/99': { body: { success: false, message: 'record not found' } },
    },
  })
  await rejectsWith(missing.portal.editKey({ id: 99, name: 'x' }), 'key_not_found')
  assert.equal(missing.calls.filter(entry => entry.method === 'PUT').length, 0)

  const refused = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'GET /api/pricing': { body: MANAGE_PRICING_BODY },
      'PUT /api/token/21/group': { body: { success: false, message: 'Group 生图专用 is unavailable or unauthorized', message_key: 'Group {{group}} is unavailable or unauthorized' } },
    },
  })
  await rejectsWith(refused.portal.editKey({ id: 21, group: '生图专用' }), 'upstream', error => assert.match(error.reason, /unavailable or unauthorized/))

  const refresh = setup({
    routes: {
      'GET /api/token/21': ({ init }) => (init.method === 'GET' && refreshCount++ === 0 ? { body: tokenBody(EDIT_TOKEN) } : { body: tokenBody({ ...EDIT_TOKEN, name: '刷新后' }) }),
      'PUT /api/token/': { body: { success: true, message: '' } },
    },
  })
  let refreshCount = 0
  const refreshed = await refresh.portal.editKey({ id: 21, name: '刷新后' })
  assert.equal(refreshed.updated, true)
  assert.equal(refreshed.key.name, '刷新后')
})

test('editKey: full PUT with scope_missing reports api_key:write', async () => {
  const { portal } = setup({
    routes: {
      'GET /api/token/21': { body: tokenBody(EDIT_TOKEN) },
      'PUT /api/token/': { status: 403, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:write', message_params: { scope: 'api_key:write' } } },
    },
  })
  await rejectsWith(portal.editKey({ id: 21, name: 'x' }), 'scope_missing', error => assert.equal(error.scope, 'api_key:write'))
})

/* ===================================================================== */
/* deleteKey                                                              */
/* ===================================================================== */

test('deleteKey: one DELETE, no retry, not-found and scope mapping', async () => {
  const ok = setup({ routes: { 'DELETE /api/token/11': { body: { success: true, message: '' } } } })
  const confirmation = { id: 11, confirmed: true }
  await rejectsWith(ok.portal.deleteKey({ id: 11 }), 'bad_input')
  await rejectsWith(ok.portal.deleteKey({ id: 11, confirmed: 'true' }), 'bad_input')
  assert.equal(ok.calls.length, 0)
  assert.deepEqual(await ok.portal.deleteKey(confirmation), { deleted: true, id: 11 })
  assert.equal(ok.calls.length, 1)
  assert.equal(ok.calls[0].method, 'DELETE')
  assert.equal(ok.calls[0].headers.authorization, `Bearer ${PAT}`)
  assert.equal(ok.calls[0].headers['content-type'], undefined)
  assert.equal(ok.calls[0].body, undefined)

  const denied = setup({
    routes: { 'DELETE /api/token/11': { status: 403, body: { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:write', message_params: { scope: 'api_key:write' } } } },
  })
  await rejectsWith(denied.portal.deleteKey(confirmation), 'scope_missing', error => assert.equal(error.scope, 'api_key:write'))
  assert.equal(denied.calls.length, 1) // never retried

  const gone = setup({ routes: { 'DELETE /api/token/11': { body: { success: false, message: 'record not found' } } } })
  await rejectsWith(gone.portal.deleteKey(confirmation), 'key_not_found')
  assert.equal(gone.calls.length, 1)

  const throttled = setup({ routes: { 'DELETE /api/token/11': { status: 429, body: null, headers: { 'retry-after': '30' } } } })
  await rejectsWith(throttled.portal.deleteKey(confirmation), 'rate_limited', error => assert.equal(error.retryAfterSeconds, 30))
  assert.equal(throttled.calls.length, 1) // a throttled delete is not replayed

  const invalid = setup({ routes: {} })
  await rejectsWith(invalid.portal.deleteKey({}), 'bad_input')
  await rejectsWith(invalid.portal.deleteKey({ id: '1/../2' }), 'bad_input')
  assert.equal(invalid.calls.length, 0)
})

/* ===================================================================== */
/* transport / security boundaries                                        */
/* ===================================================================== */

test('transport: redirects are refused and never followed', async () => {
  const { portal, calls } = setup({
    routes: { 'GET /api/status': { status: 302, body: null, headers: { location: 'https://evil.example/steal' } } },
  })
  await rejectsWith(portal.overview(), 'upstream', error => {
    assert.equal(error.status, 302)
    assert.match(error.message, /重定向/)
    assert.equal(error.message.includes('evil.example'), false)
  })
  assert.equal(calls.length, 1)
})

test('transport: site() must be a bare HTTPS (or loopback) origin without credentials', async () => {
  for (const site of ['http://nikoapi.xyz', 'https://user:pass@nikoapi.xyz', 'ftp://nikoapi.xyz', 'not a url', '']) {
    const { portal, calls } = setup({ site, routes: { 'GET /api/status': { body: STATUS_BODY } } })
    await rejectsWith(portal.market(), 'bad_input')
    assert.equal(calls.length, 0, `no request may leave for site ${site}`)
  }
  // A path on the site is normalized away: requests still target the origin only.
  const withPath = setup({ site: 'https://nikoapi.xyz/ignored/path', routes: marketRoutes() })
  await withPath.portal.market()
  for (const entry of withPath.calls) assert.equal(entry.origin, ORIGIN)

  // Loopback HTTP is allowed for local development.
  const loopback = setup({ site: 'http://127.0.0.1:3000', routes: { 'GET /api/status': { body: STATUS_BODY } } })
  await loopback.portal.market().catch(() => {})
  assert.ok(loopback.calls.length > 0)
  assert.ok(loopback.calls.every(entry => entry.origin === 'http://127.0.0.1:3000'))
})

test('transport: 401/403/429/non-JSON/oversized/network/timeout map to safe error codes', async () => {
  const unauthorized = setup({ routes: { 'DELETE /api/token/1': { status: 401, body: { success: false, message: 'Unauthorized' } } } })
  await rejectsWith(unauthorized.portal.deleteKey({ id: 1, confirmed: true }), 'credential_invalid', error => assert.equal(error.status, 401))

  const plainForbidden = setup({ routes: { 'DELETE /api/token/1': { status: 403, body: { success: false, message: 'insufficient privileges' } } } })
  await rejectsWith(plainForbidden.portal.deleteKey({ id: 1, confirmed: true }), 'forbidden', error => assert.match(error.message, /insufficient privileges/))

  const throttled = setup({ routes: { 'GET /api/status': { status: 429, body: null, headers: { 'retry-after': '12' } } } })
  await rejectsWith(throttled.portal.overview(), 'rate_limited', error => assert.equal(error.retryAfterSeconds, 12))

  const nonJson = setup({ routes: { 'GET /api/status': { body: null } } })
  const raw = createPortal({
    site: () => ORIGIN,
    requirePat: async () => PAT,
    fetch: async () => new Response('<html>not json</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  })
  await rejectsWith(raw.market(), 'upstream')
  assert.equal(nonJson.calls.length, 0)
  const badJson = setup({ routes: { 'GET /api/status': { body: { success: true, data: { version: 'x' } } } } })
  await badJson.portal.overview()
  assert.ok(badJson.calls.length > 0)

  const oversized = setup({ routes: { 'GET /api/status': { body: STATUS_BODY } }, maxBytes: 10 })
  await rejectsWith(oversized.portal.overview(), 'upstream')

  const network = createPortal({
    site: () => ORIGIN,
    requirePat: async () => PAT,
    fetch: async () => { throw new TypeError('fetch failed') },
  })
  await rejectsWith(network.market(), 'network')

  const hanging = createPortal({
    site: () => ORIGIN,
    requirePat: async () => PAT,
    timeoutMs: 20,
    fetch: (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }),
  })
  await rejectsWith(hanging.market(), 'timeout')
})

test('transport: requirePat result/errors and injected fail() are honoured', async () => {
  const empty = setup({ pat: '', routes: { 'GET /api/channel-monitor/public-summary': { body: PUBLIC_SUMMARY } } })
  const result = await empty.portal.channels()
  assert.equal(result.fallback, 'pat_missing')
  assert.equal(empty.calls[0].headers.authorization, undefined)

  const markedFail = (code, message, extra = {}) => Object.assign(new Error(message), { code, mark: 'lead-fail', ...extra })
  const injected = setup({ fail: markedFail, routes: createRoutes() })
  await rejectsWith(injected.portal.createKey({ name: '' }), 'bad_input', error => assert.equal(error.mark, 'lead-fail'))

  const storeError = createPortal({
    site: () => ORIGIN,
    requirePat: async () => { throw Object.assign(new Error('credential store is unavailable'), { code: 'no_credentials' }) },
    fail: markedFail,
    fetch: async () => jsonResponse(200, PUBLIC_SUMMARY),
  })
  const degraded = await storeError.channels()
  assert.equal(degraded.authorized, false)
  assert.equal(degraded.fallback, 'pat_missing')

  const weirdStoreError = createPortal({
    site: () => ORIGIN,
    requirePat: async () => { throw new Error('plain failure without code') },
    fail: markedFail,
    fetch: async () => jsonResponse(200, PUBLIC_SUMMARY),
  })
  const weird = await weirdStoreError.channels()
  assert.equal(weird.fallback, 'pat_missing')
})

test('portal: factory validates required collaborators and exposes exactly the documented methods', () => {
  assert.throws(() => createPortal({}), /site\(\)/)
  assert.throws(() => createPortal({ site: () => ORIGIN }), /requirePat\(\)/)
  const portal = createPortal({ site: () => ORIGIN, requirePat: async () => PAT, fetch: async () => jsonResponse(500, null) })
  assert.deepEqual(Object.keys(portal).sort(), [
    'channelDetail', 'channels', 'createKey', 'deleteKey', 'editKey', 'keyDetail', 'keys', 'market', 'modelPerformance', 'overview', 'personalChanges',
  ])
})

// Keep the shared account-key helper exercised with a second origin.
test('accountKeyFor: origin-scoped opaque hash', () => {
  const a = accountKeyFor(ORIGIN, 42)
  assert.equal(a, accountKeyFor(ORIGIN, 42))
  assert.notEqual(a, accountKeyFor('https://jp.nikoapi.xyz', 42))
  assert.notEqual(a, accountKeyFor(ORIGIN, 43))
  assert.equal(a.includes('42'), false)
})

test('market: literal fixed and multimodal tiers use the display rate, not the wallet unit or local policy', async () => {
  const row = { model_name: 'unit', quota_type: 0, billing_mode: 'tiered_expr', enable_groups: ['all'] }
  const prices = [
    'tier("一次", fixed(0.5))',
    'tier("标准", p * 2 + c * 10 + cc1h * 4 + cc12h * 8 + img * 1 + img_cr * 0.1 + img_o * 3 + ai * 5 + ao * 7)',
    'tier("A", p * 3) * (hour("Asia/Shanghai") >= 9 ? 2 : 1)',
    'tier("A", p * 0.2 + p * 0.1)',
    'tier("A", fixed(0.2)) ||| 1.2',
    'tier("A", p * -1)',
  ]
  const { portal } = setup({ routes: {
    ...marketRoutes(),
    'GET /api/status': { body: { success: true, data: { ...STATUS_BODY.data, quota_per_unit: 10 } } },
    'GET /api/pricing': { body: { ...MARKET_PRICING_BODY, data: [
      ...prices.map((billing_expr, index) => ({ ...row, model_name: `unit-${index}`, billing_expr })),
      MARKET_PRICING_BODY.data[0],
    ] } },
  } })
  const { models } = await portal.market()
  assert.deepEqual(models[0].pricesByGroup.Grok.tiers, [{ label: '一次', condition: '', kind: 'perCall', perCall: 0.7 }])
  assert.deepEqual(models[1].basePrice.tiers[0], {
    label: '标准', condition: '', kind: 'perMillion', input: 14, output: 70, cacheWrite1h: 28, cacheWrite12h: 56,
    image: 7, imageCache: 0.7, imageOutput: 21, audioInput: 35, audioOutput: 49,
  })
  for (const item of models.slice(2, 6)) assert.deepEqual(item.basePrice, { kind: 'expression' })
  assert.equal(models.at(-1).basePrice.input, 168)
})

test('market: distinguish an explicit zero multiplier from malformed, missing, unavailable and retired groups', async () => {
  const groups = ['zero', 'negative', 'large', 'missing', 'text', 'retired']
  const body = {
    success: true, usable_group: Object.fromEntries(groups.slice(0, -1).map(g => [g, g])),
    group_ratio: { zero: 0, negative: -1, large: 1e18, text: '1', retired: 0.01 },
    data: [{ ...MARKET_PRICING_BODY.data[0], enable_groups: groups }],
  }
  const { portal } = setup({ routes: { ...marketRoutes(), 'GET /api/pricing': { body } } })
  const market = await portal.market()
  const quotes = market.models[0].pricesByGroup
  assert.equal(quotes.zero.input, 0)
  for (const group of groups.slice(1)) assert.deepEqual(quotes[group], { kind: 'unknown' })
  assert.deepEqual(market.groups.map(group => group.ratio), [0, null, null, null, null])
  const invalidRates = setup({ routes: { ...marketRoutes(), 'GET /api/status': { body: { success: true,
    data: { ...STATUS_BODY.data, usd_exchange_rate: 0, price: -1 } } } } })
  const invalid = await invalidRates.portal.market()
  assert.equal(invalid.currency.price, null)
  assert.equal(invalid.currency.usdToDisplayRate, null)
  assert.equal(invalid.models[0].basePrice.kind, 'unknown')
})

test('portal: empty account directory, empty monitoring and market preserve real empty states', async () => {
  const emptyPage = { success: true, data: { page: 1, total: 0, items: [] } }
  const { portal } = setup({ routes: {
    'GET /api/status': { body: STATUS_BODY },
    'GET /api/notice': { body: { success: true, data: '' } },
    'GET /api/channel-monitor/status': { body: { success: true, data: { items: [] } } },
    'GET /api/token/': { body: emptyPage },
    'GET /api/user/self': { body: { success: true, data: { id: 7, quota: 0 } } },
    'GET /api/pricing': { body: { success: true, data: [], group_ratio: {}, usable_group: {} } },
    'GET /api/perf-metrics/summary': { body: { success: true, data: { models: [], summary: null } } },
  } })
  const overview = await portal.overview()
  assert.equal(overview.account.balance, 0)
  assert.deepEqual(overview.keys, { state: 'ok', total: 0 })
  assert.deepEqual(overview.channels.items, [])
  assert.deepEqual((await portal.keys()).keys, [])
  const market = await portal.market()
  assert.deepEqual(market.models, [])
  assert.deepEqual(market.groups, [])
  assert.equal(market.performance.summary, null)
})

test('personalChanges → privateSnapshot: price, rule, group discount and label-only changes must not be conflated', async () => {
  const snapshot = async (row, multiplier = 0.5) => {
    const { portal } = setup({ routes: { 'GET /api/pricing?view=changes': { body: {
      success: true, viewer_id: 42, group_ratio: { g: multiplier }, data: [{ ...row, enable_groups: ['g'] }],
    } } } })
    return privateSnapshot(await portal.personalChanges(), { displayCurrency: 'CNY', usdExchangeRate: 7 })
  }
  const row = MARKET_PRICING_BODY.data[2]
  const before = await snapshot(row)
  const label = await snapshot({ ...row, billing_expr: row.billing_expr.replace('默认', '标准') })
  assert.deepEqual(comparePersonal(before, label, NOW), [])
  const changed = await snapshot({ ...row, billing_expr: row.billing_expr.replace('p * 2', 'p * 3') })
  const priceChange = comparePersonal(before, changed, NOW)
  assert.equal(priceChange.length, 1)
  assert.equal(priceChange[0].kind, 'personal')
  assert.equal(priceChange[0].before, 7)
  assert.equal(priceChange[0].after, 10.5)
  assert.match(priceChange[0].field, /200000.*输入/)
  const rule = await snapshot({ ...row, billing_expr: row.billing_expr.replace('200000', '100000') })
  assert.deepEqual(comparePersonal(before, rule, NOW).map(x => x.kind), ['rule'])
  const free = await snapshot(row, 0)
  assert.deepEqual(comparePersonal(before, free, NOW).map(x => [x.kind, x.before, x.after]), [['rule', 0.5, 0]])
  const task = structuredClone(MARKET_PRICING_BODY.data[3])
  const taskBefore = await snapshot(task)
  task.billing_plugin_variants.reverse()
  task.billing_plugin_variants[0].plugin_name = '展示文案'
  task.billing_usage_schema.seconds.description = { zh: '持续时间' }
  assert.deepEqual(comparePersonal(taskBefore, await snapshot(task), NOW), [])
  task.billing_usage_schema.seconds.unit = 'minute'
  assert.deepEqual(comparePersonal(taskBefore, await snapshot(task), NOW).map(x => x.kind), ['rule'])
  const plain = MARKET_PRICING_BODY.data[0]
  const changedPlain = comparePersonal(await snapshot(plain), await snapshot({ ...plain, model_ratio: 10 }), NOW)
  assert.ok(changedPlain.length > 0 && changedPlain.every(x => x.kind === 'personal'))
})

test('personalChanges: invalid multipliers, duplicate rows or rows without valid groups cannot replace a baseline', async () => {
  const plain = { ...MARKET_PRICING_BODY.data[0], enable_groups: ['g'] }
  const base = { success: true, viewer_id: 42, group_ratio: { g: 1 }, data: [plain] }
  for (const patch of [
    { group_ratio: { g: -1 } }, { group_ratio: { g: '1' } }, { group_ratio: { g: null } },
    { group_ratio: {} }, { data: [plain, plain] }, { data: [{ ...plain, enable_groups: [] }] },
    { data: [{ ...plain, quota_type: 3 }] },
  ]) {
    const { portal } = setup({ routes: { 'GET /api/pricing?view=changes': { body: { ...base, ...patch } } } })
    await rejectsWith(portal.personalChanges(), 'upstream')
  }
  const stale = setup({ routes: { 'GET /api/pricing?view=changes': { status: 304, body: null } } })
  await rejectsWith(stale.portal.personalChanges({ etag: '*' }), 'upstream')
  assert.equal(stale.calls[0].headers['if-none-match'], undefined)
  const revalidated = setup({ routes: { 'GET /api/pricing?view=changes': { status: 304, body: null, headers: { etag: 'W/"new"' } } } })
  await rejectsWith(revalidated.portal.personalChanges({ etag: 'W/"old"' }), 'upstream')
  assert.equal((await revalidated.portal.personalChanges({ etag: '"new"' })).notModified, true)
})

test('writes: reject anonymous group preflight and invalid ratios; valid custom Auto order need not equal site default', async () => {
  const anonymous = setup({ routes: { ...createRoutes(), 'GET /api/pricing': { body: MANAGE_PRICING_BODY, headers: {} } } })
  await rejectsWith(anonymous.portal.createKey({ name: '无权', group: 'codex-Pro' }), 'credential_invalid')
  assert.equal(anonymous.calls.length, 1)
  const missing = setup({ routes: createRoutes({ pricing: { ...MANAGE_PRICING_BODY, group_ratio: {} } }) })
  await rejectsWith(missing.portal.createKey({ name: '不可用', group: 'codex-Pro' }), 'bad_input')
  assert.equal(missing.calls.length, 1)
  const explicit = setup({ routes: createRoutes() })
  await explicit.portal.createKey({ name: '自选', group: 'auto', autoGroups: ['codex-Pro', '自动组A'] })
  assert.deepEqual(explicit.calls.at(-1).body.auto_groups, ['codex-Pro', '自动组A'])
})

test('editKey: incomplete or mismatched metadata stops the write; old query settings and null IP restrictions survive', async () => {
  for (const patch of [{ id: 12 }, { model_limits: undefined }, { allow_ips: undefined }, { expired_time: null }, { unlimited_quota: 'false' }]) {
    const { portal, calls } = setup({ routes: { 'GET /api/token/11': { body: tokenBody(patch) } } })
    await rejectsWith(portal.editKey({ id: 11, name: '修改名称' }), 'incomplete')
    assert.equal(calls.length, 1)
  }
  const legacy = tokenBody({ allow_user_quota_query: undefined, allow_ips: null })
  const edit = setup({ routes: {
    'GET /api/token/11': { body: legacy },
    'PUT /api/token/': { body: tokenBody({ group: '' }) },
  } })
  await edit.portal.editKey({ id: 11, group: '' })
  const put = edit.calls.at(-1)
  assert.equal(put.path, '/api/token/')
  assert.equal(put.body.group, '')
  assert.equal(put.body.allow_ips, null)
  assert.equal(Object.hasOwn(put.body, 'allow_user_quota_query'), false)
  assert.equal(put.body.model_limits, legacy.data.model_limits)
})

test('writes: a 2xx response without explicit success is indeterminate, never replayed', async () => {
  for (const body of [null, {}, { success: 'true' }, { success: 1 }]) {
    const { portal, calls } = setup({ routes: { 'POST /api/token/': { body } } })
    await rejectsWith(portal.createKey({ name: '待核对' }), 'upstream')
    assert.equal(calls.length, 1)
  }
})

test('redaction: upstream business errors, scope params, names and credential errors never expose secrets', async () => {
  const privateText = `Bearer ${PAT} sk-not-a-real-key private@example.com`
  for (const status of [200, 403]) {
    const { portal } = setup({ routes: { 'POST /api/token/': { status, body: { success: false, message: privateText,
      message_key: privateText, code: 'ACCESS_TOKEN_SCOPE_DENIED', message_params: { scope: privateText } } } } })
    await rejectsWith(portal.createKey({ name: '测试' }), status === 403 ? 'scope_missing' : 'upstream', error => {
      assert.doesNotMatch(error.message + JSON.stringify(error), /nap_|sk-|@example/)
    })
  }
  const names = setup({ routes: {
    'GET /api/status': { body: STATUS_BODY },
    'GET /api/notice': { body: { success: true, data: '' } },
    'GET /api/token/11': { body: tokenBody({ name: privateText }) },
    'GET /api/user/self': { body: { success: true, data: { ...SELF_BODY.data, display_name: privateText, username: 'private@example.com' } } },
    'GET /api/channel-monitor/status': { body: AUTHORIZED_CHANNELS },
  } })
  assert.equal((await names.portal.overview()).account.displayName, '')
  assert.equal((await names.portal.keyDetail({ id: 11 })).name, '#11')
  const credentials = setup({ requirePatImpl: async () => { throw Object.assign(new Error(privateText), { code: 'no_credentials' }) } })
  await rejectsWith(credentials.portal.keys(), 'no_credentials', error => assert.doesNotMatch(error.message, /nap_|sk-|@example/))
  assert.equal(credentials.calls.length, 0)
})

test('transport: reject model credentials, origin changes, authenticated redirects and non-JSON gateway errors', async () => {
  const wrong = setup({ pat: 'sk-not-a-management-token' })
  await rejectsWith(wrong.portal.keys(), 'credential_invalid')
  assert.equal(wrong.calls.length, 0)
  let origin = ORIGIN
  const changing = setup({ site: () => origin, requirePatImpl: async () => { origin = 'https://custom.example'; return PAT } })
  await rejectsWith(changing.portal.keys(), 'bad_input')
  assert.equal(changing.calls.length, 0)
  origin = ORIGIN
  const midway = setup({ site: () => origin, routes: { 'GET /api/pricing': () => {
    origin = 'https://custom.example'
    return { body: MANAGE_PRICING_BODY }
  } } })
  await rejectsWith(midway.portal.createKey({ name: '站点变化', group: 'codex-Pro' }), 'bad_input')
  assert.deepEqual(midway.calls.map(entry => [entry.method, entry.origin]), [['GET', ORIGIN]])
  const redirect = setup({ routes: { 'GET /api/token/': { status: 307, body: null, headers: { location: 'https://custom.example/' } } } })
  await rejectsWith(redirect.portal.keys(), 'upstream')
  assert.equal(redirect.calls.length, 1)
  assert.equal(redirect.calls[0].origin, ORIGIN)
  assert.equal(redirect.calls[0].redirect, 'manual')
  const gate = setup({ routes: { 'GET /api/token/': new Response('<html>busy</html>', { status: 429, headers: { 'Retry-After': '8' } }) } })
  await rejectsWith(gate.portal.keys(), 'rate_limited', error => assert.equal(error.retryAfterSeconds, 8))
})

test('transport: deadline includes a body stalled after successful headers', async () => {
  const slow = setup({ timeoutMs: 20, routes: { 'GET /api/token/': ({ init }) => new Response(new ReadableStream({
    start(controller) {
      init.signal.addEventListener('abort', () => controller.error(new Error('cancelled')), { once: true })
    },
  })) } })
  await rejectsWith(slow.portal.keys(), 'timeout')
})
