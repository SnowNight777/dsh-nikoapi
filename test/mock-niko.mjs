import { createServer } from 'node:http'

export const PAT_FULL = 'nap_full_access'
export const PAT_READONLY = 'nap_read_only'
export const MODEL_KEY = 'sk-niko-secret-value'
export const SECOND_MODEL_KEY = 'sk-niko-second-value'
export const THIRD_MODEL_KEY = 'sk-niko-third-value'
export const TRAP_KEY_HEADER = 'authorization'
const initialKeys = [
  { id: 11, name: '开发专用 Key', key: 'DO_NOT_RETURN_sk-niko-deve****9f2c', group: 'default', auto_groups: null, status: 1, unlimited_quota: true, remain_quota: 0, used_quota: 1200, model_limits_enabled: false, expired_time: -1, cross_group_retry: false },
  { id: 12, name: '通用 Key · 名称很长用于验证换行显示不会撑破设置页', key: 'DO_NOT_RETURN_sk-niko-gen****71ab', group: 'auto', auto_groups: ['default', 'vip'], status: 1, unlimited_quota: false, remain_quota: 480000, used_quota: 20000, model_limits_enabled: true, expired_time: -1, cross_group_retry: true },
  { id: 13, name: '单独模型 Key', key: 'DO_NOT_RETURN_sk-niko-extra****f0ad', group: 'vip', auto_groups: null, status: 1, unlimited_quota: false, remain_quota: 250000, used_quota: 500, model_limits_enabled: false, expired_time: -1, cross_group_retry: false },
]
const initialKeySecrets = new Map([[11, MODEL_KEY], [12, SECOND_MODEL_KEY], [13, THIRD_MODEL_KEY]])
const initialCatalogs = new Map([[MODEL_KEY, ['gpt-test', 'claude-test']], [SECOND_MODEL_KEY, ['gpt-test', 'gemini-test']], [THIRD_MODEL_KEY, ['llama-test']]])
const initialModels = new Map([
  [MODEL_KEY, [
    { id: 'gpt-test', object: 'model', supported_endpoint_types: ['openai', 'openai-response'] },
    { id: 'claude-test', object: 'model', supported_endpoint_types: ['anthropic'] },
  ]],
  [SECOND_MODEL_KEY, [
    { id: 'gpt-test', object: 'model', supported_endpoint_types: ['openai'] },
    { id: 'gemini-test', object: 'model', supported_endpoint_types: ['gemini'] },
  ]],
  [THIRD_MODEL_KEY, [{ id: 'llama-test', object: 'model' }]],
])
function send(res, status, value, headers = {}) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), ...headers })
  res.end(body)
}
function bearer(req) { const match = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization ?? '').trim()); return match?.[1] ?? '' }
async function readBody(req) { const chunks = []; for await (const chunk of req) chunks.push(chunk); const text = Buffer.concat(chunks).toString('utf8'); return text.trim() ? JSON.parse(text) : {} }
async function readMultipart(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const request = new Request('http://localhost/v1/videos', { method: 'POST', headers: { 'content-type': String(req.headers['content-type'] ?? '') }, body: Buffer.concat(chunks) })
  const form = await request.formData()
  const fields = {}, files = []
  for (const [field, value] of form.entries()) {
    if (typeof value === 'string') fields[field] = value
    else files.push({ field, filename: value.name, mimeType: value.type || '', size: value.size, bytes: Buffer.from(await value.arrayBuffer()) })
  }
  return { fields, files }
}

export async function startMockNiko(options = {}) {
  const keys = structuredClone(initialKeys)
  const keySecrets = new Map(initialKeySecrets)
  const modelCatalogs = new Map([...initialCatalogs].map(([key, ids]) => [key, [...ids]]))
  const models = new Map([...initialModels].map(([key, rows]) => [key, structuredClone(rows)]))
  const videoTasks = new Map()
  const submittedVideoPayloads = []
  const submittedVideoUploads = []
  let uploadCapabilities = { max_files: 32, max_file_mb: 64, max_body_mb: 128 }
  let nextVideoId = 1
  if (options.expressionModel) {
    models.set(MODEL_KEY, [...models.get(MODEL_KEY).filter(row => row.id !== 'tiered-test'), { id: 'tiered-test', object: 'model', supported_endpoint_types: ['openai'] }])
    modelCatalogs.set(MODEL_KEY, [...new Set([...modelCatalogs.get(MODEL_KEY), 'tiered-test'])])
  }
  const requests = new Map()
  const failures = new Set()
  const rateLimited = new Set()
  const networkFailures = new Map()
  const requestGates = new Map()
  function blockNext(path) {
    let start, release
    const started = new Promise(resolve => { start = resolve })
    const released = new Promise(resolve => { release = resolve })
    const gate = { started, release, markStarted: start, wait: released }
    requestGates.set(path, gate)
    return { started, release: () => { release(); if (requestGates.get(path) === gate) requestGates.delete(path) } }
  }
  let expression = 'p * 2'
  let videoRate = 0.6
  const seenByTrap = []
  const groupUpdates = []
  const trap = createServer((req, res) => { if (typeof req.headers[TRAP_KEY_HEADER] === 'string') seenByTrap.push(req.headers[TRAP_KEY_HEADER]); send(res, 403, { success: false, message: 'forbidden' }) })
  await listen(trap)
  const trapPort = trap.address().port
  const site = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    requests.set(url.pathname, (requests.get(url.pathname) ?? 0) + 1)
    options.onRequest?.(req.method, url.pathname)
    const gate = requestGates.get(url.pathname)
    if (gate) { requestGates.delete(url.pathname); gate.markStarted(); await gate.wait }
    const networkFailureCount = networkFailures.get(url.pathname) ?? 0
    if (networkFailureCount > 0) {
      if (networkFailureCount === 1) networkFailures.delete(url.pathname)
      else networkFailures.set(url.pathname, networkFailureCount - 1)
      req.socket.destroy()
      return
    }
    if (rateLimited.has(url.pathname)) {
      const headers = { 'content-type': 'text/plain' }
      if (options.retryAfter !== undefined) headers['retry-after'] = options.retryAfter
      res.writeHead(429, headers)
      res.end('Too Many Requests')
      return
    }
    if (failures.has(url.pathname)) return send(res, 503, { success: false, message: 'synthetic upstream unavailable' })
    const token = bearer(req)
    if (url.pathname === '/api/status') return send(res, 200, { success: true, data: { version: '2026.11.06-78a1a249', quota_per_unit: 500000, quota_display_type: 'CNY', system_name: 'NikoAPI' } })
    if (url.pathname === '/pg/video-studio/capabilities' && req.method === 'GET') {
      if (!uploadCapabilities) return send(res, 404, { success: false, message: 'not found' })
      return send(res, 200, { success: true, data: { happywan_upload: uploadCapabilities } })
    }
    if (url.pathname === '/v1/videos' && req.method === 'POST') {
      if (!modelCatalogs.has(token)) return send(res, 401, { success: false, message: 'invalid key' })
      const id = `mock-video-${nextVideoId++}`
      if (String(req.headers['content-type'] ?? '').startsWith('multipart/form-data')) {
        const upload = await readMultipart(req)
        submittedVideoUploads.push(upload)
        videoTasks.set(id, { id, status: 'queued', prompt: upload.fields.prompt, params: upload.fields })
        return send(res, 200, { data: { id, status: 'queued' } })
      }
      const input = await readBody(req)
      submittedVideoPayloads.push(structuredClone(input))
      videoTasks.set(id, { id, status: 'queued', prompt: input.prompt, params: input })
      return send(res, 200, { data: { id, status: 'queued' } })
    }
    const videoContent = url.pathname.startsWith('/v1/videos/') && url.pathname.endsWith('/content') ? decodeURIComponent(url.pathname.slice('/v1/videos/'.length, -'/content'.length)) : ''
    if (videoContent) {
      const task = videoTasks.get(videoContent)
      if (!task) return send(res, 404, { success: false, message: 'not found' })
      const bytes = Buffer.from('mock-video')
      res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': bytes.length }); res.end(bytes); return
    }
    const videoStatus = url.pathname.startsWith('/v1/videos/') ? decodeURIComponent(url.pathname.slice('/v1/videos/'.length)) : ''
    if (videoStatus && !videoStatus.includes('/')) {
      const task = videoTasks.get(videoStatus)
      if (!task) return send(res, 404, { success: false, message: 'not found' })
      if (task.status === 'failed') return send(res, 200, { data: task })
      task.status = 'completed'; task.progress = 100; task.actual_cost = 0.12; task.actual_cost_currency = 'CNY'
      return send(res, 200, { data: task })
    }
    if (url.pathname === '/redirect') { res.writeHead(302, { location: `http://127.0.0.1:${trapPort}/stolen` }); res.end(); return }
    if (url.pathname === '/api/token/') {
      if (![PAT_FULL, PAT_READONLY].includes(token)) return send(res, 401, { success: false, message: 'Unauthorized, invalid access token' })
      const size = Math.max(1, Number(url.searchParams.get('size') ?? 100))
      const page = Math.max(1, Number(url.searchParams.get('p') ?? 1))
      return send(res, 200, { success: true, data: { page, page_size: size, total: keys.length, items: keys.slice((page - 1) * size, page * size) } })
    }
    if (url.pathname === '/api/token/auto-groups') return send(res, 200, { success: true, data: { groups: ['default', 'vip'], max_count: 2 } })
    const reveal = /^\/api\/token\/(\d+)\/key$/.exec(url.pathname)
    if (reveal) {
      if (token !== PAT_FULL) return send(res, 403, { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:reveal' })
      const key = keySecrets.get(Number(reveal[1]))
      return key ? send(res, 200, { success: true, data: { key } }) : send(res, 404, { success: false, message: 'not found' })
    }
    const group = /^\/api\/token\/(\d+)\/group$/.exec(url.pathname)
    if (group) {
      if (req.method !== 'PUT') return send(res, 405, { success: false, message: 'method not allowed' })
      if (token !== PAT_FULL) return send(res, 403, { success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: api_key:write' })
      const body = await readBody(req)
      const key = keys.find(row => row.id === Number(group[1]))
      if (!key) return send(res, 404, { success: false, message: 'not found' })
      if (typeof body.group !== 'string' || !body.group) return send(res, 400, { success: false, message: 'Group is required' })
      key.group = body.group
      if (Array.isArray(body.auto_groups)) key.auto_groups = body.auto_groups
      if (typeof body.cross_group_retry === 'boolean') key.cross_group_retry = body.cross_group_retry
      groupUpdates.push({ id: key.id, ...body })
      return send(res, 200, { success: true, data: key })
    }
    if (url.pathname === '/v1/models') {
      const rows = models.get(token)
      const videoOnly = token === SECOND_MODEL_KEY
      if (!rows) return send(res, 401, { success: false, message: 'invalid token' })
      return send(res, 200, { object: 'list', data: videoOnly ? [...rows, { id: 'veo-3.1-fast' }] : rows })
    }
    if (url.pathname === '/api/usage/token/') {
      if (!modelCatalogs.has(token)) return send(res, 401, { success: false, message: 'Invalid Bearer token' })
      return send(res, 200, { code: true, data: { total_granted: 500000, total_used: 20000, total_available: 480000, unlimited_quota: false, model_limits_enabled: true, model_limits: modelCatalogs.get(token), expires_at: 0, user_quota: { total_available: 9000000, total_used: 1000000 } } })
    }
    if (url.pathname === '/api/pricing') return send(res, 200, { success: true, data: [
      { model_name: 'gpt-test', quota_type: 0, model_ratio: 1, completion_ratio: 2, cache_ratio: 0.1, create_cache_ratio: 0.15, enable_groups: ['default', 'vip'], supported_endpoint_types: ['openai', 'openai-response'] },
      { model_name: 'o4-mini', quota_type: 0, model_ratio: 0.55, completion_ratio: 1, enable_groups: ['GPT官key'], supported_endpoint_types: ['openai-response'] },
      { model_name: 'claude-test', quota_type: 0, model_ratio: 2, completion_ratio: 3, cache_ratio: 0.2, create_cache_ratio: 0.3, enable_groups: ['default'], supported_endpoint_types: ['anthropic'] },
      { model_name: 'gemini-test', quota_type: 0, model_ratio: 1, completion_ratio: 1.5, cache_ratio: 0.2, create_cache_ratio: 0.2, enable_groups: ['vip'], supported_endpoint_types: ['openai-response', 'gemini'] },
      { model_name: 'llama-test', quota_type: 0, model_ratio: 1, completion_ratio: 1, cache_ratio: 0.1, create_cache_ratio: 0.1, enable_groups: ['vip'] },
      { model_name: 'per-call-test', quota_type: 1, model_price: 0.02, enable_groups: ['default'] },
      { model_name: 'veo-3.1-fast', quota_type: 0, billing_mode: 'tiered_expr', billing_expr: `u("resolution") == "720p" ? tier("720p", u("videos") * ${videoRate}) : u("resolution") == "1080p" ? tier("1080p", u("videos") * ${videoRate}) : tier("4k", u("videos") * ${videoRate * 2})`, billing_usage_schema: { videos: { type: 'number', unit: 'count', unitLabel: { zh: '次' } }, resolution: { enum: ['720p', '1080p', '4k'] } }, enable_groups: ['default', 'vip'] },
      { model_name: 'tiered-test', quota_type: 0, model_ratio: 1, billing_mode: 'tiered_expr', billing_expr: expression, enable_groups: ['default'] },
      // The model-level expression is the site's zero placeholder; the tariff is published in the plugin variant only.
      { model_name: 'happywan', quota_type: 0, billing_mode: 'tiered_expr', enable_groups: ['default', 'vip'],
        billing_expr: 'tier("base", u("input_seconds") * 0 + u("seconds") * 0)',
        billing_usage_schema: { input_seconds: { type: 'number', unit: 'second', description: { zh: '参考视频单价' } }, seconds: { type: 'number', unit: 'second', description: { zh: '视频生成单价' } }, resolution: { enum: ['480p', '720p', '1080p'] } },
        billing_plugin_variants: [{ plugin_key: 'opendesign-happywan', plugin_name: 'OpenDesign · HappyWan', billing_mode: 'tiered_expr',
          billing_expr: 'u("resolution") == "480p" ? tier("480p", u("input_seconds") * 0.5 + u("seconds") * 0.5) : u("resolution") == "720p" ? tier("720p", u("input_seconds") * 0.6 + u("seconds") * 0.6) : tier("1080p", u("input_seconds") * 0.7 + u("seconds") * 0.7)',
          billing_usage_schema: { input_seconds: { type: 'number', unit: 'second', description: { zh: '参考视频单价' } }, seconds: { type: 'number', unit: 'second', description: { zh: '视频生成单价' } }, resolution: { enum: ['480p', '720p', '1080p'] } } }] },
      { model_name: 'missing-ratio-test', quota_type: 0, model_ratio: 1, enable_groups: ['default'] },
    ], group_ratio: { default: 0.5, vip: 0.2, 'GPT官key': 0.15 }, usable_group: { default: '默认分组说明', vip: '开发分组说明', 'GPT官key': 'SVIP有效价' }, auto_groups: ['default', 'vip'] }, [PAT_FULL, PAT_READONLY].includes(token) ? { 'auth-version': 'synthetic-account-identity' } : {})
    return send(res, 404, { success: false, message: 'not found' })
  })
  await listen(site)
  return { origin: `http://127.0.0.1:${site.address().port}`, trapOrigin: `http://127.0.0.1:${trapPort}`, seenByTrap, groupUpdates, requests, failures, rateLimited, keys, models, modelCatalogs, submittedVideoPayloads, submittedVideoUploads, blockNext,
    setVideoRate(value) { videoRate = value },
    setUploadCapabilities(value) { uploadCapabilities = value },
    resetVideoActivity() {
      nextVideoId = 1
      videoTasks.clear()
      submittedVideoPayloads.length = 0
      submittedVideoUploads.length = 0
      for (const path of [...requests.keys()]) if (path === '/v1/videos' || path.startsWith('/v1/videos/')) requests.delete(path)
    },
    failNetwork(path, count = 1) { if (count > 0) networkFailures.set(path, count) },
    deleteKey(id) {
      const index = keys.findIndex(key => key.id === id)
      if (index >= 0) keys.splice(index, 1)
      keySecrets.delete(id)
    },
    setKeyStatus(id, status) { const key = keys.find(row => row.id === id); if (key) key.status = status },
    registerVideoTask(id) { videoTasks.set(id, { id, status: 'queued', params: {} }) },
    failVideoTask(id, message) { videoTasks.set(id, { id, status: 'failed', error: message, params: {} }) },
    setExpression(value) { expression = value },
    setModels(key, rows) { models.set(key, structuredClone(rows)); modelCatalogs.set(key, rows.map(row => row.id)) },
    async close() { await Promise.all([close(site), close(trap)]) } }
}
function listen(server) { return new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) }) }
function close(server) { return new Promise(resolve => server.close(resolve)) }
