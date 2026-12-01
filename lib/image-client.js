/**
 * Image transport: the only place that talks to `images` endpoints.
 *
 * The key is passed per call and never stored here; files are written by
 * `saveImages`, which always resolves the destination before creating it.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { lookup as dnsLookup } from 'node:dns/promises'
import https from 'node:https'
import { isIP } from 'node:net'
import { isAbsolute, join, resolve } from 'node:path'

export class ImageError extends Error {
  constructor(message, code = 'image_failed') {
    super(message)
    this.name = 'ImageError'
    this.code = code
  }
}

const STATUS_CODES = { 401: 'credential_invalid', 402: 'quota_exhausted', 403: 'permission_denied', 404: 'model_missing', 413: 'too_large', 429: 'rate_limited' }
const MAX_IMAGES = 4
const SUPPORTED_SIZES = ['1024x1024', '1536x1024', '1024x1536', '1792x1024', '1024x1792', 'auto']

/** @param {object} options */
export function createImageClient({ baseUrl, fetch: fetchImpl = globalThis.fetch, timeoutMs = 180_000 }) {
  const origin = new URL(baseUrl).origin

  async function send(path, { method = 'GET', key, body, form } = {}) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    timer.unref?.()
    const headers = {}
    if (key) headers.authorization = `Bearer ${key}`
    if (body) headers['content-type'] = 'application/json'
    let response
    try {
      response = await fetchImpl(origin + path, { method, headers, body: body ? JSON.stringify(body) : form, signal: controller.signal, redirect: 'error' })
    } catch (error) {
      if (error?.name === 'AbortError') throw new ImageError('the image request timed out', 'timeout')
      throw new ImageError('the image request could not reach the site', 'network')
    } finally { clearTimeout(timer) }
    let payload = null
    try { payload = await response.json() } catch { payload = null }
    if (!response.ok) {
      const code = STATUS_CODES[response.status] ?? (response.status >= 500 ? 'upstream' : 'upstream')
      throw new ImageError(payload?.error?.message ? `site rejected the request (${response.status})` : `site rejected the request (${response.status})`, code)
    }
    if (payload && payload.success === false) throw new ImageError('the site refused the image request', 'upstream')
    return payload ?? {}
  }

  return {
    origin,

    /** Model ids this Key may use. The site is the source of truth; no name guessing here. */
    async listModels(key) {
      const payload = await send('/v1/models', { key })
      const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.models) ? payload.models : []
      const out = []
      const seen = new Set()
      for (const row of rows) {
        const id = typeof row === 'string' ? row : row?.id
        if (typeof id !== 'string' || !id.trim() || seen.has(id)) continue
        seen.add(id)
        out.push({ id: id.trim(), endpointTypes: Array.isArray(row?.supported_endpoint_types) ? row.supported_endpoint_types.filter(type => typeof type === 'string') : [] })
        if (out.length >= 2000) break
      }
      return out
    },

    /** Public price table plus the group ratios needed to turn list price into a real price. */
    async pricing() {
      const payload = await send('/api/pricing')
      return {
        rows: Array.isArray(payload?.data) ? payload.data : [],
        groupRatio: payload?.group_ratio && typeof payload.group_ratio === 'object' ? payload.group_ratio : {},
      }
    },

    /** text to image */
    async generate({ key, model, prompt, size, n = 1 }) {
      const payload = await send('/v1/images/generations', { method: 'POST', key, body: {
        model, prompt, n: Math.max(1, Math.min(MAX_IMAGES, Number(n) || 1)),
        ...(size && size !== 'auto' ? { size } : {}),
      } })
      return collectImages(payload)
    },

    /** image to image: the reference image goes up as multipart, never as base64 in a JSON body */
    async edit({ key, model, prompt, size, image, filename = 'reference.png', mime = 'image/png' }) {
      const form = new FormData()
      form.append('model', model)
      form.append('prompt', prompt)
      form.append('image', new Blob([image], { type: mime }), filename)
      if (size && size !== 'auto') form.append('size', size)
      const payload = await send('/v1/images/edits', { method: 'POST', key, form })
      return collectImages(payload)
    },
  }
}

function collectImages(payload) {
  const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.images) ? payload.images : []
  const images = []
  for (const row of rows) {
    if (typeof row === 'string') { images.push({ url: row }); continue }
    const b64 = row?.b64_json ?? row?.b64 ?? row?.base64
    if (typeof b64 === 'string' && b64.length > 0) images.push({ base64: b64, revisedPrompt: row?.revised_prompt })
    else if (typeof row?.url === 'string' && row.url) images.push({ url: row.url, revisedPrompt: row?.revised_prompt })
  }
  if (!images.length) throw new ImageError('the site returned no image', 'empty_result')
  return images
}

/** Pass any non-empty size through; the upstream model decides which values it supports. */
export function normalizeSize(value) {
  if (typeof value !== 'string' || !value.trim()) return 'auto'
  return value.trim()
}

const MAGIC = [
  { ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { ext: 'webp', bytes: [0x52, 0x49, 0x46, 0x46] },
  { ext: 'gif', bytes: [0x47, 0x49, 0x46, 0x38] },
]

export function imageExtension(buffer) {
  for (const rule of MAGIC) if (rule.bytes.every((byte, index) => buffer?.[index] === byte)) return rule.ext
  return 'png'
}

export function decodeImage(image) {
  if (typeof image?.base64 === 'string') return Buffer.from(image.base64, 'base64')
  throw new ImageError('the site returned an image the plugin could not decode', 'empty_result')
}

/** Resolve the destination, create it, then write every image. Never silently retargets. */
export async function saveImages(buffers, { dir, baseDir = process.cwd(), prefix = 'nikoapi', at = new Date() }) {
  const target = typeof dir === 'string' && dir.trim() ? dir.trim() : ''
  if (!target) throw new ImageError('no output directory was given', 'bad_dir')
  const resolved = isAbsolute(target) ? resolve(target) : resolve(baseDir, target)
  try { await mkdir(resolved, { recursive: true }) }
  catch { throw new ImageError(`the output directory could not be created: ${resolved}`, 'bad_dir') }
  const stamp = at.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const files = []
  for (const [index, buffer] of buffers.entries()) {
    const name = `${prefix}-${stamp}${buffers.length > 1 ? `-${index + 1}` : ''}.${imageExtension(buffer)}`
    const path = join(resolved, name)
    await writeFile(path, buffer)
    files.push(path)
  }
  return files
}

/** Reject IPv4 ranges that are not globally routable. */
function isPublicIpv4(address) {
  if (isIP(address) !== 4) return false
  const [a, b, c] = address.split('.').map(Number)
  return !(a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && c === 0)
    || (a === 192 && b === 0 && c === 2)
    || (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100))
    || (a === 203 && b === 0 && c === 113))
}

/** Only global unicast IPv6 is allowed; mapped IPv4 uses the IPv4 policy above. */
function isPublicIpv6(address) {
  if (isIP(address) !== 6) return false
  const value = address.toLowerCase()
  if (value.startsWith('::ffff:')) return isPublicIpv4(value.slice(7))
  const first = Number.parseInt(value.split(':')[0] || '0', 16)
  return (first & 0xe000) === 0x2000 && !value.startsWith('2001:db8:')
}

function isPublicAddress(address) {
  return isPublicIpv4(address) || isPublicIpv6(address)
}

/** Download from a dynamic public HTTPS host, pinning the request to a vetted DNS address. */
export async function downloadImage(url, { origin, lookup = dnsLookup, request = https.request, timeoutMs = 60_000 } = {}) {
  let parsed
  try { parsed = new URL(url) } catch { throw new ImageError('the site returned an unusable image address', 'upstream') }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port && parsed.port !== '443') {
    throw new ImageError('the site returned an unsupported image address', 'upstream')
  }
  const hostname = parsed.hostname.replace(/^\\[|\\]$/g, '')
  let addresses
  if (isIP(hostname)) addresses = [{ address: hostname, family: isIP(hostname) }]
  else {
    try { addresses = await lookup(hostname, { all: true, verbatim: true }) }
    catch { throw new ImageError('the image host could not be resolved', 'network') }
  }
  if (!Array.isArray(addresses) || addresses.length === 0 || addresses.some(row => !isPublicAddress(row?.address))) {
    throw new ImageError('the image host does not resolve exclusively to public addresses', 'upstream')
  }
  const address = addresses[0]
  const buffer = await new Promise((resolve, reject) => {
    const req = request({
      protocol: 'https:', hostname, port: 443, method: 'GET', path: `${parsed.pathname}${parsed.search}`,
      servername: isIP(hostname) ? undefined : hostname, timeout: timeoutMs, maxHeaderSize: 16 * 1024,
      headers: { accept: 'image/*' },
      lookup(_host, options, callback) {
        if (options?.all) callback(null, [address])
        else callback(null, address.address, address.family)
      },
    }, response => {
      const status = response.statusCode ?? 0
      if (status < 200 || status >= 300) {
        response.resume()
        reject(new ImageError('the image could not be downloaded', 'upstream'))
        return
      }
      const chunks = []
      let length = 0
      response.on('data', chunk => { length += chunk.length; chunks.push(chunk) })
      response.on('end', () => length ? resolve(Buffer.concat(chunks, length)) : reject(new ImageError('the downloaded image was empty', 'upstream')))
      response.on('error', () => reject(new ImageError('the image could not be downloaded', 'network')))
    })
    req.on('timeout', () => req.destroy(new ImageError('the image download timed out', 'timeout')))
    req.on('error', error => reject(error instanceof ImageError ? error : new ImageError('the image could not be downloaded', 'network')))
    req.end()
  })
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new ImageError('the downloaded image was empty', 'upstream')
  return buffer
}

