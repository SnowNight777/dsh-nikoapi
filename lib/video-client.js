import { mkdir, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, resolve } from 'node:path'

import { MAX_REFERENCE_IMAGES, videoCapabilities } from './video-capabilities.js'
import { VideoError } from './video-errors.js'
import { createHappyWanForm } from './video-happywan.js'

export { MAX_REFERENCE_IMAGES }
export { VideoError }
export const MAX_REFERENCE_BYTES = 1_572_864
export const MAX_VIDEO_BYTES = 512 * 1024 * 1024

export function normalizeSiteOrigin(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new VideoError('site address must be a valid HTTPS origin', 'bad_input')
  let url
  try { url = new URL(value.trim()) } catch { throw new VideoError('site address must be a valid HTTPS origin', 'bad_input') }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new VideoError('enter only the site origin, without a path or credentials', 'bad_input')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new VideoError('only HTTPS (or loopback HTTP) sites are allowed', 'bad_input')
  }
  return url.origin
}

export function normalizeVideoRequest(input = {}) {
  const model = typeof input.model === 'string' ? input.model.trim() : ''
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
  if (!model || model.length > 512) throw new VideoError('choose a video model', 'bad_input')
  if (!prompt || prompt.length > 4000) throw new VideoError('prompt must contain 1–4000 characters', 'bad_input')
  if (input.aspect !== undefined && !['landscape', 'portrait'].includes(input.aspect)) throw new VideoError('aspect must be landscape or portrait', 'bad_input')
  const capability = videoCapabilities(model)
  if (input.resolution !== undefined && (typeof input.resolution !== 'string' || !input.resolution.trim() || input.resolution.length > 64)) throw new VideoError('resolution must be a non-empty string up to 64 characters', 'bad_input')
  if (capability && input.resolution !== undefined && !capability.resolutions.includes(input.resolution)) throw new VideoError(`${model} resolutions supported by this plugin profile: ${capability.resolutions.join(', ')}`, 'bad_input')
  if (input.referenceMode !== undefined && !['none', 'start_end', 'references'].includes(input.referenceMode)) throw new VideoError('reference mode is invalid', 'bad_input')
  const aspect = input.aspect === 'portrait' ? 'portrait' : 'landscape'
  const resolution = input.resolution ?? (capability?.resolutions.includes('720p') ? '720p' : capability?.resolutions[0] ?? '720p')
  const frames = Array.isArray(input.referenceImages) ? input.referenceImages : []
  const maxImages = capability?.maxReferenceImages
  if (maxImages !== undefined && frames.length > maxImages) throw new VideoError(`${model} supports at most ${maxImages} reference images by this plugin profile`, 'bad_input')
  const referenceVideoUrls = input.referenceVideoUrls === undefined ? [] : input.referenceVideoUrls
  if (!Array.isArray(referenceVideoUrls) || referenceVideoUrls.some(value => typeof value !== 'string' || !value || value.length > 100 * 1024 * 1024)) {
    throw new VideoError('referenceVideoUrls must contain valid video URLs or bounded video data URLs', 'bad_input')
  }
  const maxVideos = capability?.maxReferenceVideos
  if (referenceVideoUrls.length && maxVideos === 0) throw new VideoError(`${model} has no reference-video input in this plugin profile`, 'bad_input')
  if (maxVideos !== undefined && referenceVideoUrls.length > maxVideos) throw new VideoError(`${model} supports at most ${maxVideos} reference videos by this plugin profile`, 'bad_input')
  const videoDurations = Array.isArray(input.referenceVideoDurations) ? input.referenceVideoDurations : []
  if (videoDurations.length && videoDurations.length !== referenceVideoUrls.length) throw new VideoError('referenceVideoDurations must align with referenceVideoUrls', 'bad_input')
  const knownVideoDurations = referenceVideoUrls.map((_, index) => {
    const value = videoDurations[index]
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
  })
  let referenceVideoSeconds = referenceVideoUrls.length === 0 ? 0
    : knownVideoDurations.every(value => value !== null) ? knownVideoDurations.reduce((sum, value) => sum + value, 0) : null
  if (input.referenceVideoSeconds !== undefined) {
    if (typeof input.referenceVideoSeconds !== 'number' || !Number.isFinite(input.referenceVideoSeconds) || input.referenceVideoSeconds <= 0) {
      throw new VideoError('referenceVideoSeconds must be a positive finite total duration', 'bad_input')
    }
    if (!referenceVideoUrls.length || knownVideoDurations.every(value => value !== null)) throw new VideoError('referenceVideoSeconds is only needed when a reference-video URL duration is unknown', 'bad_input')
    const unknownCount = knownVideoDurations.filter(value => value === null).length
    if (capability && (input.referenceVideoSeconds < unknownCount * 2 || input.referenceVideoSeconds > unknownCount * (capability.maxReferenceVideoSeconds ?? 30))) {
      throw new VideoError(`${model} reference video duration must be 2–${capability.maxReferenceVideoSeconds ?? 30} seconds per video`, 'bad_input')
    }
    referenceVideoSeconds = knownVideoDurations.reduce((sum, value) => sum + (value ?? 0), 0) + input.referenceVideoSeconds
  }
  if (capability && referenceVideoUrls.length && referenceVideoSeconds !== null) {
    if (knownVideoDurations.some(value => value !== null && (value < 2 || value > (capability.maxReferenceVideoSeconds ?? 30)))) {
      throw new VideoError(`${model} reference videos must be 2–${capability.maxReferenceVideoSeconds ?? 30} seconds each`, 'bad_input')
    }
    if (referenceVideoSeconds > (capability.maxReferenceVideoTotalSeconds ?? 30)) {
      throw new VideoError(`${model} reference videos have a combined duration limit of ${capability.maxReferenceVideoTotalSeconds ?? 30} seconds`, 'bad_input')
    }
  }
  const mode = input.referenceMode ?? (frames.length ? 'references' : 'none')
  if (mode === 'start_end' && (frames.length < 1 || frames.length > 2)) throw new VideoError('start/end-frame mode needs one or two ordered images', 'bad_input')
  if (mode === 'references' && frames.length < 1 && referenceVideoUrls.length < 1) throw new VideoError('reference mode needs at least one image or video', 'bad_input')
  if (maxImages !== undefined && mode === 'references' && frames.length > maxImages) throw new VideoError(`${model} reference-image mode supports at most ${maxImages} images by this plugin profile`, 'bad_input')
  if (mode === 'none' && frames.length) throw new VideoError('unexpected reference image data', 'bad_input')
  const durationKey = mode === 'references' ? 'references' : mode === 'none' ? 'text' : frames.length === 2 ? 'startEnd' : 'start'
  const durations = capability?.durations[durationKey]
  let seconds = Number(input.seconds)
  if (!Number.isSafeInteger(seconds) || seconds < 1) seconds = durations?.includes(8) ? 8 : durations?.[0] ?? 8
  if (durations && !durations.includes(seconds)) throw new VideoError(`${model} ${mode} mode supports ${durations.join(', ')} seconds by this plugin profile`, 'bad_input')
  const references = frames.map((value, index) => {
    if (typeof value !== 'string' || value.length > Math.ceil(MAX_REFERENCE_BYTES * 4 / 3) + 128 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)) {
      throw new VideoError(`reference image ${index + 1} is invalid or too large`, 'bad_input')
    }
    const encoded = value.slice(value.indexOf(',') + 1)
    if (Buffer.from(encoded, 'base64').byteLength > MAX_REFERENCE_BYTES) throw new VideoError(`reference image ${index + 1} exceeds 1.5 MiB`, 'bad_input')
    return value
  })
  const payload = { model, prompt, seconds: String(seconds), resolution,
    size: aspect === 'portrait' ? '720x1280' : '1280x720' }
  if (referenceVideoUrls.length) payload.reference_videos = referenceVideoUrls
  if (mode === 'start_end') payload.input_reference = references
  else if (mode === 'references') payload.reference_images = references
  return { model, prompt, aspect, seconds, resolution, referencesCount: references.length, referenceMode: mode,
    referenceVideoCount: referenceVideoUrls.length, referenceVideoSeconds, payload }
}

function statusOf(value) {
  const status = String(value ?? '').toLowerCase()
  if (['queued', 'pending', 'created', 'submitted'].includes(status)) return 'queued'
  if (['processing', 'in_progress', 'running'].includes(status)) return 'in_progress'
  if (['completed', 'succeeded', 'success', 'done'].includes(status)) return 'completed'
  if (['failed', 'error', 'cancelled', 'canceled'].includes(status)) return 'failed'
  return 'unknown'
}
function taskData(body) { return body?.data && typeof body.data === 'object' ? body.data : body ?? {} }

export const MAX_UPSTREAM_ERROR_BYTES = 16 * 1024
const MAX_UPSTREAM_ERROR_CHARS = 500

function safeErrorMessage(value) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=_-]+/gi, '[image data omitted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk|pk)-[A-Za-z0-9_-]{8,}\b/gi, '[redacted key]')
    .replace(/\b(api[_ -]?key|access[_ -]?token|authorization|secret|token)\s*[:=]\s*[^,;\s]+/gi, '$1=[redacted]')
    .trim()
    .slice(0, MAX_UPSTREAM_ERROR_CHARS)
}

function errorMessageFromBody(body) {
  if (typeof body === 'string') return safeErrorMessage(body)
  if (!body || typeof body !== 'object') return ''
  const error = body.error
  const candidates = [
    typeof error === 'string' ? error : '',
    error?.message, error?.detail, error?.description,
    body.message, body.msg, body.detail, body.error_description, body.reason,
  ]
  const message = candidates.find(value => typeof value === 'string' && value.trim())
  const detail = safeErrorMessage(message)
  const rawCode = error && typeof error === 'object' ? error.code : body.code
  const safeCode = safeErrorMessage(rawCode)
  const code = /^[a-z0-9_.-]{1,80}$/i.test(safeCode) ? safeCode : ''
  return detail ? (code && !detail.toLowerCase().includes(code.toLowerCase()) ? `${code}: ${detail}` : detail) : ''
}

async function boundedResponseText(response) {
  const body = response?.body
  if (!body?.getReader) return ''
  const declared = Number(response.headers?.get?.('content-length'))
  if (Number.isFinite(declared) && declared > MAX_UPSTREAM_ERROR_BYTES) {
    await body.cancel?.().catch?.(() => {})
    return ''
  }
  const reader = body.getReader(), chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_UPSTREAM_ERROR_BYTES) {
        await reader.cancel().catch(() => {})
        return ''
      }
      chunks.push(Buffer.from(value))
    }
    return Buffer.concat(chunks, size).toString('utf8')
  } catch { return '' }
  finally { try { reader.releaseLock() } catch {} }
}

async function upstreamError(response, action = 'video service') {
  const text = await boundedResponseText(response)
  let detail = ''
  if (text) {
    try { detail = errorMessageFromBody(JSON.parse(text)) }
    catch {
      const contentType = String(response.headers?.get?.('content-type') ?? '').toLowerCase()
      if (contentType.startsWith('text/plain')) detail = safeErrorMessage(text)
    }
  }
  const status = Number(response.status) || null
  const prefix = status ? `${action} returned HTTP ${status}` : `${action} rejected the request`
  const reason = detail ? `: ${detail}` : ''
  return new VideoError(`${prefix}${reason}`, status === 429 ? 'rate_limited' : 'upstream', status)
}

export function createVideoClient({ baseUrl, fetch: fetchImpl = globalThis.fetch, timeoutMs = 300_000 }) {
  const origin = normalizeSiteOrigin(baseUrl)
  const request = async (path, { method = 'GET', key, json, formData, timeout = timeoutMs, allowTaskError = false } = {}) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    timer.unref?.()
    try {
      const response = await fetchImpl(`${origin}${path}`, {
        method, headers: { accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}) },
        ...(json ? { body: JSON.stringify(json) } : formData ? { body: formData } : {}), signal: controller.signal, redirect: 'error',
      })
      if (!response.ok) throw await upstreamError(response)
      let body
      try { body = await response.json() } catch { throw new VideoError('video service returned invalid JSON', 'upstream') }
      if (!allowTaskError && (body?.success === false || body?.error)) {
        const detail = errorMessageFromBody(body)
        throw new VideoError(detail ? `video service rejected the request: ${detail}` : 'video service rejected the request', 'upstream_rejected', response.status)
      }
      return body
    } catch (error) {
      if (error instanceof VideoError) throw error
      throw new VideoError(error?.name === 'AbortError' ? 'video request timed out' : 'video service could not be reached', error?.name === 'AbortError' ? 'timeout' : 'network')
    } finally { clearTimeout(timer) }
  }
  return {
    origin,
    async listModels(key) {
      const body = await request('/v1/models', { key })
      const rows = Array.isArray(body?.data) ? body.data : Array.isArray(body?.models) ? body.models : []
      const seen = new Set(), models = []
      for (const row of rows) {
        const id = typeof row === 'string' ? row : row?.id
        if (typeof id !== 'string' || !id.trim() || seen.has(id.trim())) continue
        const value = id.trim(); seen.add(value)
        models.push({ id: value, name: typeof row?.name === 'string' && row.name ? row.name : value, price: null })
        if (models.length >= 2000) break
      }
      return models
    },
    /** Public transport limits for HappyWan multipart uploads; old gateways fall back to the client defaults. */
    async happyWanUploadLimits() {
      try {
        const body = await request('/pg/video-studio/capabilities', { timeout: 5_000 })
        const caps = body?.data?.happywan_upload
        if ([caps?.max_files, caps?.max_file_mb, caps?.max_body_mb].every(value => Number.isSafeInteger(value) && value > 0)) {
          return { signed: true, files: Math.min(32, caps.max_files), fileMB: caps.max_file_mb, bodyMB: caps.max_body_mb }
        }
      } catch {}
      return { signed: false, files: 5, fileMB: 64, bodyMB: 50 }
    },
    async submitHappyWan(key, fields, files) {
      const upload = files.length > 0
      const body = await request('/v1/videos', {
        method: 'POST', key,
        ...(upload ? { formData: createHappyWanForm(fields, files) } : { json: fields }),
      })
      const data = taskData(body)
      const id = data.id ?? data.task_id ?? body?.id ?? body?.task_id
      if (typeof id !== 'string' && typeof id !== 'number' || String(id ?? '').trim() === '') {
        throw new VideoError('video service did not return a task id; submission outcome is unknown', 'submission_unknown')
      }
      return { id: String(id), status: statusOf(data.status ?? data.state ?? 'queued'), progress: Number.isFinite(data.progress) ? Math.max(0, Math.min(100, data.progress)) : null,
        expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null }
    },
    async submit(key, input) {
      const normalized = normalizeVideoRequest(input)
      const body = await request('/v1/videos', { method: 'POST', key, json: normalized.payload })
      const data = taskData(body)
      const id = data.id ?? data.task_id ?? body?.id ?? body?.task_id
      if (typeof id !== 'string' && typeof id !== 'number' || String(id ?? '').trim() === '') throw new VideoError('video service did not return a task id; submission outcome is unknown', 'submission_unknown')
      return { id: String(id), status: statusOf(data.status ?? data.state ?? 'queued'), progress: Number.isFinite(data.progress) ? Math.max(0, Math.min(100, data.progress)) : null,
        expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null, normalized }
    },
    async status(key, id) {
      const body = await request(`/v1/videos/${encodeURIComponent(id)}`, { key, timeout: 30_000, allowTaskError: true })
      const data = taskData(body)
      const rawStatus = data.status ?? data.state
      const status = statusOf(rawStatus)
      const hasError = data.success === false
        || data.error !== undefined && data.error !== null && data.error !== false && data.error !== ''
        || data.error_message !== undefined && data.error_message !== null && data.error_message !== ''
        || data.failure_reason !== undefined && data.failure_reason !== null && data.failure_reason !== ''
        || status === 'failed'
      const detail = hasError ? errorMessageFromBody(data) : ''
      const finalStatus = hasError ? 'failed' : status
      const rawCharge = data.actual_cost ?? data.charged_amount
      const chargeValue = typeof rawCharge === 'number' && Number.isFinite(rawCharge) && rawCharge >= 0 ? rawCharge
        : typeof rawCharge === 'string' && rawCharge.trim() && Number.isFinite(Number(rawCharge)) && Number(rawCharge) >= 0 ? Number(rawCharge) : null
      const currency = typeof data.actual_cost_currency === 'string' ? data.actual_cost_currency.slice(0, 16)
        : typeof data.currency === 'string' ? data.currency.slice(0, 16) : ''
      return { status: finalStatus, progress: Number.isFinite(data.progress) ? Math.max(0, Math.min(100, data.progress)) : null,
        expiresAt: typeof data.expires_at === 'string' ? data.expires_at : null,
        actualCost: chargeValue === null ? null : { amount: chargeValue, currency: currency || 'unknown' },
        error: hasError ? (detail || 'video task failed upstream') : '' }
    },
    async content(key, id) {
      const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 300_000); timer.unref?.()
      try {
        const response = await fetchImpl(`${origin}/v1/videos/${encodeURIComponent(id)}/content`, { headers: { authorization: `Bearer ${key}`, accept: 'video/*, application/octet-stream' }, signal: controller.signal, redirect: 'error' })
        if (!response.ok) throw await upstreamError(response, 'video download')
        const rawContentLength = response.headers?.get?.('content-length')
        const contentLength = rawContentLength !== null && rawContentLength !== undefined && String(rawContentLength).trim() !== '' ? Number(rawContentLength) : NaN
        if (Number.isFinite(contentLength) && contentLength > MAX_VIDEO_BYTES) throw new VideoError('downloaded video exceeds the 512 MiB safety limit', 'too_large')
        let data
        if (!response.body?.getReader) {
          if (!Number.isFinite(contentLength)) throw new VideoError('video download requires a bounded streaming response', 'upstream')
          data = Buffer.from(await response.arrayBuffer())
        } else {
          const reader = response.body.getReader(), chunks = []; let size = 0
          try {
            while (true) {
              const { done, value } = await reader.read()
              if (done) break
              const chunk = Buffer.from(value); size += chunk.length
              if (size > MAX_VIDEO_BYTES) { await reader.cancel().catch(() => {}); throw new VideoError('downloaded video exceeds the 512 MiB safety limit', 'too_large') }
              chunks.push(chunk)
            }
          } finally { reader.releaseLock?.() }
          data = Buffer.concat(chunks, size)
        }
        if (!data.length || data.length > MAX_VIDEO_BYTES) throw new VideoError('downloaded video is empty or exceeds the 512 MiB safety limit', 'too_large')
        return data
      } catch (error) {
        if (error instanceof VideoError) throw error
        throw new VideoError(error?.name === 'AbortError' ? 'video download timed out' : 'video download failed', error?.name === 'AbortError' ? 'timeout' : 'network')
      } finally { clearTimeout(timer) }
    },
  }
}

export async function saveVideo(buffer, { dir, baseDir = process.cwd(), at = new Date(), taskId = 'video' }) {
  const target = typeof dir === 'string' && dir.trim() ? dir.trim() : ''
  if (!target) throw new VideoError('set a default output directory first', 'bad_dir')
  const base = isAbsolute(target) ? resolve(target) : resolve(baseDir, target)
  const folder = join(base, '视频')
  try { await mkdir(folder, { recursive: true }) } catch { throw new VideoError('the video output directory could not be created', 'bad_dir') }
  const stamp = at.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const safeId = basename(String(taskId)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'video'
  const path = join(folder, `nikoapi-${stamp}-${safeId}.mp4`)
  try { await writeFile(path, buffer, { flag: 'wx' }) } catch { throw new VideoError('the video file could not be saved', 'bad_dir') }
  return path
}

export { statusOf as normalizeVideoStatus }
