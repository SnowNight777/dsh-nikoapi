import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { VideoError } from './video-client.js'

// Local videos are embedded as data URLs because this plugin has no file-upload service.
// Public HTTPS URLs avoid reading or copying large files through the DSH process.
export const MAX_REFERENCE_VIDEO_BYTES = 64 * 1024 * 1024
export const MAX_REFERENCE_VIDEO_TOTAL_BYTES = 64 * 1024 * 1024

function readBox(bytes, offset, end) {
  if (offset + 8 > end) return null
  const size32 = bytes.readUInt32BE(offset)
  const type = bytes.toString('ascii', offset + 4, offset + 8)
  let headerSize = 8, size
  if (size32 === 1) {
    if (offset + 16 > end) return null
    const extended = bytes.readBigUInt64BE(offset + 8)
    if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return null
    size = Number(extended); headerSize = 16
  } else size = size32 === 0 ? end - offset : size32
  if (size < headerSize || offset + size > end) return null
  return { type, start: offset, body: offset + headerSize, end: offset + size, size }
}

function videoMetadata(bytes) {
  if (bytes.length < 16 || bytes.toString('ascii', 4, 8) !== 'ftyp') {
    throw new VideoError('reference video must be an MP4 or MOV file', 'bad_input')
  }
  const majorBrand = bytes.toString('ascii', 8, 12)
  const mime = majorBrand === 'qt  ' ? 'video/quicktime' : 'video/mp4'
  let moov = null
  for (let offset = 0; offset < bytes.length;) {
    const box = readBox(bytes, offset, bytes.length)
    if (!box) break
    if (box.type === 'moov') { moov = box; break }
    offset = box.end
  }
  if (!moov) return { mime, durationSeconds: null }
  for (let offset = moov.body; offset < moov.end;) {
    const box = readBox(bytes, offset, moov.end)
    if (!box) break
    if (box.type === 'mvhd') {
      if (box.body + 20 > box.end) return { mime, durationSeconds: null }
      const version = bytes[box.body]
      const timescaleOffset = box.body + (version === 1 ? 20 : 12)
      const durationOffset = box.body + (version === 1 ? 24 : 16)
      if (timescaleOffset + 4 > box.end) return { mime, durationSeconds: null }
      const timescale = bytes.readUInt32BE(timescaleOffset)
      let duration
      if (version === 1) {
        if (durationOffset + 8 > box.end) return { mime, durationSeconds: null }
        const raw = bytes.readBigUInt64BE(durationOffset)
        if (raw > BigInt(Number.MAX_SAFE_INTEGER)) return { mime, durationSeconds: null }
        duration = Number(raw)
      } else {
        if (durationOffset + 4 > box.end) return { mime, durationSeconds: null }
        duration = bytes.readUInt32BE(durationOffset)
      }
      const durationSeconds = timescale > 0 && duration > 0 ? duration / timescale : null
      return { mime, durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null }
    }
    offset = box.end
  }
  return { mime, durationSeconds: null }
}

function safeUrlDisplay(url) {
  let path = ''
  try { path = decodeURIComponent(url.pathname) } catch { path = url.pathname }
  const file = basename(path)
  return file ? `${url.hostname}/${file}` : url.hostname
}

function normalizeHttpsUrl(value, index) {
  let url
  try { url = new URL(value) } catch { throw new VideoError(`reference video ${index + 1} must be an absolute local path or HTTPS URL`, 'bad_input') }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !url.hostname || value.length > 4096) {
    throw new VideoError(`reference video ${index + 1} must be an HTTPS URL without credentials or a fragment`, 'bad_input')
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  const ipv4 = host.split('.').map(Number)
  const privateIpv4 = ipv4.length === 4 && ipv4.every(part => Number.isInteger(part) && part >= 0 && part <= 255)
    && (ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127 || ipv4[0] >= 224
      || ipv4[0] === 169 && ipv4[1] === 254 || ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31
      || ipv4[0] === 192 && ipv4[1] === 168 || ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127)
  const privateIpv6 = host === '::' || host === '::1' || /^::ffff:(?:0:)?(?:127\.|10\.|192\.168\.)/i.test(host)
    || /^f[cd]/i.test(host) || /^fe[89ab]/i.test(host) || /^ff/i.test(host)
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')
    || (isIP(host) === 4 && privateIpv4) || privateIpv6) {
    throw new VideoError(`reference video ${index + 1} URL must use a public host`, 'bad_input')
  }
  return url
}

/** Load ordered local files or public HTTPS URLs without exposing file bytes in quote metadata. */
export async function loadVideoReferences(references) {
  if (references === undefined || Array.isArray(references) && references.length === 0) {
    return { urls: [], signature: '', order: [], durationSeconds: 0, urlCount: 0 }
  }
  if (!Array.isArray(references) || references.some(value => typeof value !== 'string' || !value.trim() || value.length > 4096)) {
    throw new VideoError('referenceVideos must be an ordered list of local video paths or HTTPS URLs', 'bad_input')
  }
  const urls = [], order = [], hash = createHash('sha256')
  let localBytes = 0, knownDuration = 0, unknownLocalDuration = false, urlCount = 0
  for (let index = 0; index < references.length; index++) {
    const value = references[index].trim()
    if (/^https:/i.test(value)) {
      const url = normalizeHttpsUrl(value, index)
      urls.push(url.href)
      urlCount++
      hash.update(String(index)).update('\0url\0').update(url.href).update('\0')
      order.push({ position: index + 1, type: 'video', source: 'url', filename: safeUrlDisplay(url), durationSeconds: null })
      continue
    }
    if (!isAbsolute(value)) throw new VideoError(`reference video ${index + 1} must be an absolute local file path or HTTPS URL`, 'bad_input')
    const requested = resolve(value)
    const file = await realpath(requested).catch(() => null)
    if (!file) throw new VideoError(`reference video ${index + 1} was not found`, 'bad_input')
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) throw new VideoError(`reference video ${index + 1} must be a regular file`, 'bad_input')
    const handle = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)).catch(() => null)
    if (!handle) throw new VideoError(`reference video ${index + 1} could not be opened`, 'bad_input')
    let bytes
    try {
      const meta = await handle.stat()
      if (!meta.isFile() || meta.size < 16 || meta.size > MAX_REFERENCE_VIDEO_BYTES) {
        throw new VideoError(`reference video ${index + 1} must be a regular file no larger than 64 MiB; use a public HTTPS URL for larger files`, 'too_large')
      }
      localBytes += meta.size
      if (localBytes > MAX_REFERENCE_VIDEO_TOTAL_BYTES) {
        throw new VideoError('combined local reference videos exceed 64 MiB; use public HTTPS URLs for larger videos', 'too_large')
      }
      bytes = Buffer.alloc(meta.size)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) throw new VideoError(`reference video ${index + 1} changed while being read`, 'bad_input')
        offset += bytesRead
      }
    } catch (error) {
      if (error instanceof VideoError) throw error
      throw new VideoError(`reference video ${index + 1} could not be read`, 'bad_input')
    } finally { await handle.close().catch(() => {}) }
    const metadata = videoMetadata(bytes)
    if (metadata.durationSeconds === null) unknownLocalDuration = true
    else knownDuration += metadata.durationSeconds
    urls.push(`data:${metadata.mime};base64,${bytes.toString('base64')}`)
    hash.update(String(index)).update('\0file\0').update(bytes).update('\0')
    order.push({ position: index + 1, type: 'video', source: 'local', filename: basename(file), durationSeconds: metadata.durationSeconds })
  }
  return { urls, signature: hash.digest('hex'), order, localDurationSeconds: unknownLocalDuration ? null : knownDuration, urlCount }
}
