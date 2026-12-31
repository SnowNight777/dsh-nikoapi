// Pure view-model checks against the same script fragments bundled for DSH.
// DOM layout and actual button navigation belong to the separate Chrome suite.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { channelsFromStatusBody, publicSummaryFromBody } from '../lib/portal/normalize.js'

const read = file => readFile(new URL(`../ui/${file}`, import.meta.url), 'utf8')
const scripts = await Promise.all(['overview.js', 'channels.js'].map(read))
const view = runInNewContext(scripts.join('\n') + `\n;({nkHeroStatus, nkBalanceView, nkSiteOrigin,
  nkPublicHighlights, nkChannelMetrics, nkChannelError, nkShouldRefresh,
  nkBucketTitle, nkFamOf, nkSortChannels})`, { URL })

test('local Key or stored token alone cannot claim a verified account; restricted balance is never zero', () => {
  const info = { connection: { keys: [{ id: 7 }], managementToken: { configured: true } } }
  assert.equal(view.nkHeroStatus({}, info).text, '正在验证账号…')
  for (const state of ['missing', 'unauthorized', 'forbidden', 'error']) {
    const account = { state, balance: null }
    assert.notEqual(view.nkHeroStatus({ account }, info).text, '已连接')
    assert.equal(view.nkBalanceView(account).kind, 'state')
  }
  const account = { state: 'connected', displayName: 'QA', balance: 0, currency: 'USD' }
  assert.equal(view.nkBalanceView(account).text, '$ 0.00')
  assert.equal(view.nkHeroStatus({ account }, info).text, '已连接')
  assert.equal(view.nkHeroStatus({ account, stale: true }, info).retry, true)
})

test('main site shortcuts take only the current management origin, never chat lines or query strings', () => {
  const info = { site: { origin: 'https://admin.example:8443/path?foo=1#section' }, lines: { chat: 'https://models.example' } }
  assert.equal(view.nkSiteOrigin({ site: { origin: 'https://old.example' } }, info), 'https://admin.example:8443')
  for (const origin of ['http://external.example', 'https://name@bad.example', 'not-a-url']) {
    assert.equal(view.nkSiteOrigin({}, { site: { origin } }), 'https://nikoapi.xyz')
  }
  assert.equal(view.nkSiteOrigin({}, { site: { origin: 'http://127.0.0.1:8000' } }), 'http://127.0.0.1:8000')
})

test('latest public highlights include the baseline independently of personal read state and order', () => {
  const personal = { source: 'personal', at: 100, kind: 'rule' }
  const events = [2, 3, 1, 4].map(at => ({ source: 'public', kind: 'ratioDown', at }))
  const inbox = { publicChanges: [...events, personal] }
  assert.deepEqual(Array.from(view.nkPublicHighlights(inbox, [personal]), e => e.at), [4, 3, 2])
  assert.equal(inbox.publicChanges[0].at, 2)
  assert.equal(view.nkPublicHighlights({}, [personal]).length, 0)
  assert.equal(view.nkPublicHighlights({ publicChanges: [] }, events).length, 0)
  assert.equal(view.nkPublicHighlights({}, events).length, 3)
})

test('anonymous channels expose only the summary; a zero success rate differs from no samples', () => {
  const data = publicSummaryFromBody({ data: { monitors: [
    { id: 1, public_name: 'Codex', status: 'failed', success_rate: 0, cache_enabled: true, cache_display_rate: 70, display_first_token_ms: 5 },
    { id: 2, public_name: 'Claude', status: 'unknown', success_rate: null },
  ] } })
  const metrics = view.nkChannelMetrics(data.items[0])
  assert.equal(data.authorized, false)
  assert.equal(metrics.rate, '0.00%')
  assert.equal(metrics.speed, '—')
  assert.equal(metrics.cache, null)
  assert.equal(view.nkChannelMetrics(data.items[1]).rate, null)
  assert.equal(view.nkFamOf(data.items[0]), 'GPT')
})

test('authorized metrics use compensated cache and first-token fields, include real per-bucket counts', () => {
  const result = channelsFromStatusBody({ data: { bucket_seconds: 300, items: [{
    id: 7, public_name: 'GPT backup', group_category: 'Gemini', status: 'degraded',
    success_rate: 75, success_count: 3, failure_count: 1, display_first_token_ms: 45, average_first_token_ms: 650,
    first_token_samples: 3, cache_enabled: true, cache_hit_rate: 23, cache_display_rate: 45.67,
    timeline: [{ start_at: 1800000000, success_count: 3, failure_count: 1, status: 'degraded', success_rate: 75 }],
  }] } })
  const item = result.items[0]
  const metrics = view.nkChannelMetrics(item)
  assert.equal(item.requests, 4)
  assert.equal(view.nkFamOf(item), 'Gemini')
  assert.equal(metrics.speed, '45 ms')
  assert.equal(metrics.speedLabel, '平均首字')
  assert.equal(metrics.cache, '45.67%')
  assert.equal(view.nkBucketTitle(item.timeline[0], result.bucketSeconds), '16:00 至 16:05 · 降级 · 成功率 75.00% · 成功 3 · 失败 1')
  assert.equal(view.nkChannelMetrics({ ...item, avgFirstTokenMs: 0 }).speed, '0 s')
  assert.equal(view.nkChannelMetrics({ ...item, cacheHitRate: null }).cache, '—')
  assert.equal(view.nkChannelMetrics({ ...item, firstTokenSamples: 0, avgDurationMs: 5600 }).speedLabel, '平均耗时')
})

test('failed and degraded channels come first, preserving server order within one status', () => {
  const channels = ['operational', 'degraded', 'unknown', 'degraded', 'failed'].map((status, id) => ({ id, status }))
  assert.deepEqual(Array.from(view.nkSortChannels(channels), c => c.id), [4, 1, 3, 2, 0])
  assert.equal(channels[0].id, 0)
  assert.equal(view.nkSortChannels([]).length, 0)
  assert.match(view.nkChannelError({ code: 'rate_limited', retryAfterSeconds: 42 }), /42 秒后/)
})

test('60-second refresh waits for a visible page without an active pause, detail or settings dialog', () => {
  const args = { visible: true, now: 90_000, lastOkAt: 30_000 }
  assert.equal(view.nkShouldRefresh(args), true)
  assert.equal(view.nkShouldRefresh({ ...args, now: 89_999 }), false)
  for (const block of [{ visible: false }, { paused: true }, { detailOpen: true }, { modalOpen: true }]) {
    assert.equal(view.nkShouldRefresh({ ...args, ...block, seconds: 0 }), false)
  }
  assert.equal(view.nkShouldRefresh({ visible: true, lastOkAt: null }), true)
})
