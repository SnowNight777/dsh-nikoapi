import { normalizeSiteOrigin } from './video-client.js'

const types = ['chat', 'image', 'video']
const invalid = message => Object.assign(new Error(message), { code: 'bad_input' })

export function address(raw) {
  if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw.trim()) || /[?#\\]/.test(raw)) throw invalid('请输入 HTTPS 地址，可带 /v1')
  return normalizeSiteOrigin(raw.trim().replace(/\/v1\/?$/, ''))
}

function rows(input, custom) {
  const found = new Map()
  if (Array.isArray(input)) for (const row of input.slice(0, 100)) {
    try {
      const url = address(row?.url)
      if (!found.has(url)) found.set(url, { url, name: String(row.route || row.name || row.description || new URL(url).host).slice(0, 100), custom })
    } catch { /* A malformed upstream entry is not a usable destination. */ }
  }
  return [...found.values()]
}

export function readLines(raw) {
  const custom = rows(raw?.custom, true)
  const official = rows(raw?.official, false)
  const result = { custom, official }
  for (const type of types) {
    const allowed = [...custom, ...official].some(row => row.url === raw?.[type])
    result[type] = allowed && raw.approved?.[type] === raw[type] ? raw[type] : null
  }
  result.approved = Object.fromEntries(types.map(type => [type, result[type]]))
  return result
}

export function advertised(site, status) {
  return rows([{ url: site, name: '主站默认' }, ...(status?.apiInfo ?? [])], false)
}

export function planLines(previous, input, site, official) {
  if (!Array.isArray(input?.custom) || input.custom.length > 50) throw invalid('自定义线路过多')
  const custom = rows(input.custom, true)
  if (custom.length !== input.custom.length || custom.some(row => official.some(line => row.url === line.url))) throw invalid('地址无效或重复')
  const result = { official, custom, approved: {} }
  for (const type of types) {
    const target = address(input[type])
    if (target !== site && !official.some(row => row.url === target)) {
      if (!custom.some(row => row.url === target)) throw invalid('请先添加该线路')
      if (target !== previous[type] && input.confirm?.[type] !== target) throw invalid('使用自定义线路前，请明确确认模型 Key 的发送目标')
    }
    result[type] = result.approved[type] = target === site ? null : target
  }
  return result
}

// Only a public HTTP availability check. No credentials, redirects or model requests.
export async function measureLine(raw, fetchFn = fetch) {
  const url = address(raw)
  const start = performance.now()
  const response = await fetchFn(`${url}/api/status`, { method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(6000) })
  const ms = Math.round(performance.now() - start)
  await response.body?.cancel()
  return { url, ms, reachable: response.ok, status: response.status }
}
