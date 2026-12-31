/**
 * Origin-pinned JSON transport for the NikoAPI dashboard portal.
 *
 * Every request is built from the current management origin plus a fixed path
 * chosen by `lib/portal.js`; callers can never pass a URL or a target host.
 * Redirects are never followed, browser cookies are never attached, public
 * calls carry no Authorization header, and only the management PAT obtained
 * from `requirePat()` is used for management reads/writes.
 */

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024

/** Loopback hosts may use plain HTTP (local tests only); everything else needs TLS. */
function isLoopback(hostname) {
  const name = String(hostname).toLowerCase()
  return name === 'localhost' || name === '127.0.0.1' || name === '[::1]' || name === '::1'
}

/**
 * Normalize the origin returned by `site()`. Anything that is not a bare
 * HTTPS origin (or a loopback HTTP origin) is refused before a request is made.
 * @param {unknown} value
 * @param {(code: string, message: string, extra?: object) => Error} fail
 */
export function portalOrigin(value, fail) {
  let url
  try {
    url = new URL(String(value ?? ''))
  } catch {
    throw fail('bad_input', '管理站点地址无效，已拒绝请求')
  }
  if (url.username !== '' || url.password !== '') throw fail('bad_input', '管理站点地址不得包含凭据，已拒绝请求')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) {
    throw fail('bad_input', '管理站点必须使用 HTTPS，已拒绝请求')
  }
  return url.origin
}

/**
 * @param {object} options
 * @param {() => string} options.site current management origin
 * @param {() => Promise<string>} options.requirePat management token supplier
 * @param {(code: string, message: string, extra?: object) => Error} options.fail error factory
 * @param {typeof fetch} [options.fetch]
 * @param {number} [options.timeoutMs]
 * @param {number} [options.maxBytes]
 */
export function createTransport({ site, requirePat, fail, fetch: fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES }) {
  const fetchFn = fetchImpl ?? globalThis.fetch
  let managementOrigin
  function currentOrigin() {
    const origin = portalOrigin(site(), fail)
    managementOrigin ??= origin
    // Recreate the portal on a site change. A preflight and its write must
    // never straddle two origins even if a supplied callback changes mid-call.
    if (origin !== managementOrigin) throw fail('bad_input', '管理站点已变化，请刷新后重试')
    return origin
  }

  /** Never propagate a credential-store exception: it may contain the secret. */
  async function managementToken() {
    let value
    try {
      value = await requirePat()
    } catch (error) {
      if (error?.code === 'no_credentials') throw fail('no_credentials', '无法访问凭据存储')
      throw fail('pat_missing', '尚未保存管理令牌')
    }
    if (typeof value !== 'string' || value.trim() === '') throw fail('pat_missing', '尚未保存管理令牌')
    const token = value.trim()
    if (/^sk-|[^\x21-\x7e]/i.test(token)) throw fail('credential_invalid', '管理令牌格式有误，请勿使用模型 Key')
    return token
  }

  /**
   * One JSON exchange pinned to the management origin.
   * @param {object} request
   * @param {string} request.path fixed API path, e.g. `/api/status`
   * @param {string} [request.method] GET/POST/PUT/DELETE
   * @param {boolean} [request.auth] attach the management token
   * @param {unknown} [request.json] JSON request body
   * @param {string} [request.etag] If-None-Match value
   * @param {boolean} [request.notModified] return HTTP 304 instead of throwing
   */
  async function send(request) {
    const { path, method = 'GET', auth = false, json, etag, notModified = false } = request
    if (typeof path !== 'string' || !path.startsWith('/api/') || path.includes('#')) {
      throw fail('bad_input', '非法的请求路径，已拒绝请求')
    }
    const origin = currentOrigin()
    let url
    try {
      url = new URL(path, origin)
    } catch {
      throw fail('bad_input', '非法的请求路径，已拒绝请求')
    }
    if (url.origin !== origin) throw fail('bad_input', '请求目标不是当前管理站点，已拒绝请求')
    if (typeof fetchFn !== 'function') throw fail('network', '当前环境不支持网络请求')

    const headers = { accept: 'application/json' }
    if (auth) {
      const token = await managementToken()
      currentOrigin()
      headers.authorization = `Bearer ${token}`
    }
    if (etag !== undefined) headers['if-none-match'] = etag
    let body
    if (json !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(json)
    }

    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort() }, timeoutMs)
    try {
      let response
      try {
        response = await fetchFn(url.href, {
          method,
          headers,
          body,
          redirect: 'manual',
          credentials: 'omit',
          signal: controller.signal,
        })
      } catch {
        throw fail('network', '无法连接主站，请检查网络后重试')
      }
      // Keep the deadline active until the last byte, not just until headers arrive.
      return await decode(response, notModified ? etag : undefined)
    } catch (error) {
      if (controller.signal.aborted) throw fail('timeout', '主站请求超时，请稍后重试', { timeoutMs })
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  async function decode(response, sentEtag) {
    const status = response?.status
    if (typeof status !== 'number') throw fail('network', '主站没有返回有效响应')
    const header = name => (typeof response.headers?.get === 'function' ? response.headers.get(name) : null)

    if (status >= 300 && status < 400) {
      await response.body?.cancel?.().catch(() => {})
      if (status === 304) {
        const etag = safeEtag(header('etag'))
        if (!sentEtag || (header('etag') != null && etag?.replace(/^W\//, '') !== sentEtag.replace(/^W\//, ''))) {
          throw fail('upstream', '主站返回了意外的缓存版本', { status })
        }
        return { status, notModified: true, etag, body: null }
      }
      throw fail('upstream', '主站返回了重定向，已拒绝跟随', { status })
    }

    let text = ''
    try {
      text = await readBounded(response, maxBytes)
    } catch {
      throw fail('upstream', '主站响应超过大小限制或无法读取')
    }
    let parsed
    if (text.trim() !== '') {
      try {
        parsed = JSON.parse(text)
      } catch {
        // A gateway can answer 401/403/429 with HTML instead of JSON.
        if (status >= 200 && status < 300) throw fail('upstream', '主站返回了无法解析的响应', { status })
      }
    }

    if (status === 401) {
      throw fail('credential_invalid', '管理令牌无效或已过期（HTTP 401）', { status })
    }
    if (status === 403) {
      const scope = scopeFromDeniedBody(parsed)
      if (scope !== null) throw fail('scope_missing', `管理令牌缺少所需权限：${scope}`, { status, scope })
      const reason = reasonText(parsed)
      throw fail('forbidden', reason ? `主站拒绝了访问（HTTP 403）：${reason}` : '主站拒绝了访问（HTTP 403）', { status })
    }
    if (status === 429) {
      const retryAfterSeconds = retryAfterSecondsOf(header('retry-after'))
      throw fail('rate_limited', '主站限流，请稍后再试（HTTP 429）', retryAfterSeconds === null ? { status } : { status, retryAfterSeconds })
    }
    if (status < 200 || status >= 300) {
      throw fail('upstream', `主站返回异常状态（HTTP ${status}）`, { status })
    }
    return { status, notModified: false, authenticated: !!header('auth-version'), etag: safeEtag(header('etag')), body: parsed ?? null }
  }

  return {
    origin: currentOrigin,
    send,
  }
}

export function safeEtag(value) {
  if (typeof value !== 'string' || /(?:nap_|sk-)/i.test(value)) return null
  return /^(?:W\/)?"[a-zA-Z0-9._-]{1,128}"$/.test(value) ? value : null
}

/** The scope a 403 response names, or null when it is a plain forbidden answer. */
export function scopeFromDeniedBody(body) {
  if (body === null || typeof body !== 'object') return null
  const denied = body.code === 'ACCESS_TOKEN_SCOPE_DENIED'
  const message = typeof body.message === 'string' ? body.message : ''
  const fromParams = body.message_params !== null && typeof body.message_params === 'object' && typeof body.message_params.scope === 'string'
    ? body.message_params.scope.trim()
    : ''
  const fromMessage = /(?:lacks the required permission:\s*)([a-z_]+:[a-z_]+)/i.exec(message)?.[1] ?? ''
  if (!denied && fromParams === '' && fromMessage === '') return null
  const scope = fromParams || fromMessage
  return /^(?:profile:read|api_key:(?:read|write|reveal))$/.test(scope) ? scope : 'unknown'
}

/** Only fixed, recognized messages may reach an error object. Do not reflect arbitrary server text. */
export function reasonText(body) {
  if (body === null || typeof body !== 'object') return ''
  const raw = typeof body.message === 'string' && body.message.trim() !== ''
    ? body.message
    : typeof body.message_key === 'string' ? body.message_key : ''
  const message = raw.trim()
  if (/(?:not found|does not exist|不存在)/i.test(message)) return 'record not found'
  if (/^(?:Auto group|Group) .+ is unavailable or unauthorized$/i.test(message)) return 'Group is unavailable or unauthorized'
  if (/^(?:Maximum number of tokens reached \((?:\d+|\{\{max\}\})\)|insufficient privileges|Token name is too long|Quota value cannot be negative|A token can select at most \d+ Auto groups)$/i.test(message)) return message
  return ''
}

function retryAfterSecondsOf(header) {
  const value = typeof header === 'string' ? header.trim() : ''
  if (value === '') return null
  if (/^\d+$/.test(value)) return Number(value)
  const at = Date.parse(value)
  if (!Number.isFinite(at)) return null
  return Math.max(0, Math.ceil((at - Date.now()) / 1000))
}

async function readBounded(response, maxBytes) {
  if (response.body === null || response.body === undefined) return ''
  if (typeof response.body.getReader !== 'function') {
    const text = await response.text()
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('too large')
    return text
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error('too large')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).toString('utf8')
}
