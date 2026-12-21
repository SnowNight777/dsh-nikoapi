import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { VideoError } from './video-errors.js'

// NikoAPI's HappyWan plugin and the user-supplied video client define this wire contract.
// File parts are uploaded to POST /v1/videos; the gateway handles the signed OpenDesign uploads.
export const HAPPY_WAN_MODEL = 'happywan'
export const HAPPY_WAN_RATIOS = Object.freeze(['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
export const HAPPY_WAN_RESOLUTIONS = Object.freeze(['480p', '720p', '1080p'])
export const HAPPY_WAN_LEGACY_LIMITS = Object.freeze({ signed: false, files: 5, fileMB: 64, bodyMB: 50 })

const MiB = 1024 * 1024
const TYPE_LIMITS = Object.freeze({ image: 50, video: 10, audio: 10 })
const TYPE_MAX_BYTES = Object.freeze({ image: 30 * MiB, video: 200 * MiB, audio: 15 * MiB })
const TYPE_MIMES = Object.freeze({
  image: new Set(['image/jpeg', 'image/png', 'image/webp', 'image/bmp']),
  video: new Set(['video/mp4', 'video/quicktime']),
  audio: new Set(['audio/mpeg', 'audio/wav']),
})
const EXTENSIONS = Object.freeze({
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/bmp': 'bmp',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
})
const MODES = ['none', 'start_end', 'references', 'edit', 'extend']

const fail = (message, code = 'bad_input') => new VideoError(`HappyWan: ${message}`, code)

function normalizedLimits(value) {
  if (!value || typeof value !== 'object') return HAPPY_WAN_LEGACY_LIMITS
  const { signed, files, fileMB, bodyMB } = value
  if (typeof signed !== 'boolean' || ![files, fileMB, bodyMB].every(item => Number.isSafeInteger(item) && item > 0)) {
    return HAPPY_WAN_LEGACY_LIMITS
  }
  return { signed, files: Math.min(32, files), fileMB, bodyMB }
}

function pathList(value, label) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length === 0 || value.some(path => typeof path !== 'string' || !path.trim() || path.length > 4096)) {
    throw fail(`${label} must be a non-empty array of absolute local file paths`)
  }
  return value.map(path => path.trim())
}

function jpegInfo(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) { offset++; continue }
    let marker = bytes[offset + 1]
    offset += 2
    while (marker === 0xff && offset < bytes.length) marker = bytes[offset++]
    if ([0xd8, 0xd9, 0x01].includes(marker) || marker >= 0xd0 && marker <= 0xd7) continue
    if (offset + 2 > bytes.length) break
    const length = bytes.readUInt16BE(offset)
    if (length < 2 || offset + length > bytes.length) break
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) return null
      const height = bytes.readUInt16BE(offset + 3), width = bytes.readUInt16BE(offset + 5)
      return width > 0 && height > 0 ? { mimeType: 'image/jpeg', width, height } : null
    }
    offset += length
  }
  return null
}

function imageInfo(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      && bytes.toString('ascii', 12, 16) === 'IHDR') {
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
    return width > 0 && height > 0 ? { mimeType: 'image/png', width, height } : null
  }
  const jpeg = jpegInfo(bytes)
  if (jpeg) return jpeg
  if (bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = bytes.toString('ascii', 12, 16)
    if (['VP8 ', 'VP8L', 'VP8X'].includes(chunk)) return { mimeType: 'image/webp', width: null, height: null }
  }
  if (bytes.length >= 26 && bytes.toString('ascii', 0, 2) === 'BM') {
    const dib = bytes.readUInt32LE(14)
    if (dib === 12) {
      const width = bytes.readUInt16LE(18), height = bytes.readUInt16LE(20)
      return width > 0 && height > 0 ? { mimeType: 'image/bmp', width, height } : null
    }
    if (dib >= 40 && 14 + dib <= bytes.length) {
      const width = bytes.readInt32LE(18), height = Math.abs(bytes.readInt32LE(22))
      return width > 0 && height > 0 ? { mimeType: 'image/bmp', width, height } : null
    }
  }
  return null
}

function audioMimeType(bytes) {
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav'
  if (bytes.length >= 3 && bytes.toString('ascii', 0, 3) === 'ID3') return 'audio/mpeg'
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg'
  return null
}

function boxAt(bytes, offset, end) {
  if (offset + 8 > end) return null
  const size32 = bytes.readUInt32BE(offset)
  const type = bytes.toString('ascii', offset + 4, offset + 8)
  let header = 8, size
  if (size32 === 1) {
    if (offset + 16 > end) return null
    const extended = bytes.readBigUInt64BE(offset + 8)
    if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return null
    size = Number(extended); header = 16
  } else size = size32 === 0 ? end - offset : size32
  if (size < header || offset + size > end) return null
  return { type, body: offset + header, end: offset + size }
}

function childBoxes(bytes, start, end) {
  const boxes = []
  let offset = start
  while (offset < end) {
    const box = boxAt(bytes, offset, end)
    if (!box) return null
    boxes.push(box)
    offset = box.end
  }
  return offset === end ? boxes : null
}

function videoInfo(bytes, filename) {
  if (bytes.length < 16) return null
  const top = childBoxes(bytes, 0, bytes.length)
  if (!top) return null
  const ftyp = top.find(box => box.type === 'ftyp')
  const moov = top.find(box => box.type === 'moov')
  if (!ftyp || ftyp.end - ftyp.body < 8 || !moov) return null
  const brand = bytes.toString('ascii', ftyp.body, ftyp.body + 4)
  const mimeType = brand === 'qt  ' || filename.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4'
  const children = childBoxes(bytes, moov.body, moov.end)
  if (!children) return null
  let durationSeconds = null, hasVideo = false
  const mvhd = children.filter(box => box.type === 'mvhd')
  if (mvhd.length !== 1) return null
  const header = mvhd[0]
  if (header.end - header.body < 20) return null
  const version = bytes[header.body]
  if (version !== 0 && version !== 1) return null
  const timescaleOffset = header.body + (version === 1 ? 20 : 12)
  const durationOffset = header.body + (version === 1 ? 24 : 16)
  if (timescaleOffset + 4 > header.end) return null
  const timescale = bytes.readUInt32BE(timescaleOffset)
  let duration
  if (version === 1) {
    if (durationOffset + 8 > header.end) return null
    const raw = bytes.readBigUInt64BE(durationOffset)
    if (raw > BigInt(Number.MAX_SAFE_INTEGER)) return null
    duration = Number(raw)
  } else {
    if (durationOffset + 4 > header.end) return null
    duration = bytes.readUInt32BE(durationOffset)
  }
  if (timescale > 0 && duration > 0) durationSeconds = duration / timescale
  for (const trak of children.filter(box => box.type === 'trak')) {
    const trakChildren = childBoxes(bytes, trak.body, trak.end)
    if (!trakChildren) return null
    for (const mdia of trakChildren.filter(box => box.type === 'mdia')) {
      const mdiaChildren = childBoxes(bytes, mdia.body, mdia.end)
      if (!mdiaChildren) return null
      for (const hdlr of mdiaChildren.filter(box => box.type === 'hdlr')) {
        if (hdlr.body + 12 <= hdlr.end && bytes.toString('ascii', hdlr.body + 8, hdlr.body + 12) === 'vide') hasVideo = true
      }
    }
  }
  return hasVideo && durationSeconds !== null && durationSeconds > 0 && durationSeconds <= 3600
    ? { mimeType, durationSeconds } : null
}

async function readLocalFile(path, kind, index, maxBytes) {
  const label = `HappyWan ${kind} ${index + 1}`
  if (!isAbsolute(path)) throw fail(`${label} must be an absolute local file path`)
  const file = await realpath(resolve(path)).catch(() => null)
  if (!file) throw fail(`${label} was not found`)
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) throw fail(`${label} must be a regular file`)
  const handle = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)).catch(() => null)
  if (!handle) throw fail(`${label} could not be opened`)
  let bytes
  try {
    const meta = await handle.stat()
    if (!meta.isFile() || meta.size < 1) throw fail(`${label} is empty or changed while being read`)
    if (meta.size > maxBytes) {
      throw new VideoError(`HappyWan: ${label} (${basename(file)}) exceeds the ${Math.floor(maxBytes / MiB)} MiB limit for this request`, 'too_large')
    }
    bytes = Buffer.alloc(meta.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw fail(`${label} changed while being read`)
      offset += bytesRead
    }
  } catch (error) {
    if (error instanceof VideoError) throw error
    throw fail(`${label} could not be read`)
  } finally { await handle.close().catch(() => {}) }
  return { file, filename: basename(file), bytes }
}

function parseDuration(value, name) {
  if (typeof value === 'string' && /^(?:-1|\d{1,2})$/.test(value)) value = Number(value)
  if (!Number.isInteger(value) || value !== -1 && (value < 2 || value > 45)) {
    throw fail(`${name} must be -1 (smart duration) or an integer from 2 to 45 seconds`)
  }
  return value
}

function boolValue(value, name, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw fail(`${name} must be a boolean`)
  return value
}

function signatureOf(files) {
  const hash = createHash('sha256')
  for (const [index, file] of files.entries()) {
    hash.update(String(index)).update('\0').update(file.field).update('\0').update(file.mimeType).update('\0').update(String(file.size)).update('\0').update(file.bytes).update('\0')
  }
  return hash.digest('hex')
}

/** Normalize HappyWan fields and read original upload bytes; no network and no data-URL conversion. */
export async function prepareHappyWanRequest(input = {}, { limits: requestedLimits } = {}) {
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
  if (!prompt || prompt.length > 4000) throw fail('prompt must contain 1–4000 characters')
  if (Object.hasOwn(input, 'referenceImages')) throw fail('pass local image file paths, not image bytes')
  if (input.referenceVideoSeconds !== undefined) throw fail('referenceVideoSeconds is not allowed; upload the original video and the gateway reads its duration')
  if (input.aspect !== undefined && !['landscape', 'portrait'].includes(input.aspect)) throw fail('aspect must be landscape or portrait')
  const limits = normalizedLimits(requestedLimits)
  const imagePaths = pathList(input.referenceImagePaths, 'referenceImagePaths')
  const videoPaths = pathList(input.referenceVideos, 'referenceVideos')
  const audioPaths = pathList(input.referenceAudioPaths, 'referenceAudioPaths')
  if (input.duration !== undefined && input.duration !== null && typeof input.duration !== 'number' && typeof input.duration !== 'string') {
    throw fail('duration must be a number')
  }
  const requestedDuration = input.duration !== undefined ? parseDuration(input.duration, 'duration') : undefined
  const requestedSeconds = input.seconds !== undefined ? parseDuration(input.seconds, 'seconds') : undefined
  if (requestedDuration !== undefined && requestedSeconds !== undefined && requestedDuration !== requestedSeconds) throw fail('conflicting video durations')
  let duration = requestedDuration ?? requestedSeconds
  const totalMedia = imagePaths.length + videoPaths.length + audioPaths.length
  if (input.referenceMode !== undefined && !MODES.includes(input.referenceMode)) throw fail('referenceMode is invalid')
  if (input.referenceMode === 'edit' || input.referenceMode === 'extend') {
    if (videoPaths.length !== 1) throw fail(`${input.referenceMode} requires exactly one source video in referenceVideos`)
  }
  let mode = input.referenceMode
  if (mode === undefined) {
    if (videoPaths.length || audioPaths.length) mode = 'references'
    else if (imagePaths.length === 0) mode = 'none'
    else if (imagePaths.length === 1) mode = 'start_end'
    else throw fail('choose start_end or references mode for multiple images')
  }
  if (mode === 'none' && totalMedia) throw fail('referenceMode none cannot be combined with media; choose start_end, references, edit or extend')
  if (mode === 'start_end') {
    if (imagePaths.length < 1 || imagePaths.length > 2) throw fail('start_end mode needs one or two ordered images')
    if (videoPaths.length || audioPaths.length) throw fail('start_end frames cannot be combined with reference videos or audio')
  }
  if (mode === 'references' && !totalMedia) throw fail('reference mode needs at least one image, video or audio reference')
  if (mode === 'edit' || mode === 'extend') {
    if (videoPaths.length !== 1) throw fail(`${mode} requires exactly one source video in referenceVideos`)
  }
  if (duration === undefined) duration = mode === 'edit' ? -1 : 5
  if (mode === 'edit' && duration !== -1) throw fail('video editing requires duration -1 (smart duration)')
  const inline = totalMedia > 0 && !limits.signed
  if (inline && duration > 30) throw fail('the current gateway supports at most 30 seconds with inline media; choose 30 seconds or less, or -1 for smart duration')
  if (totalMedia > limits.files) throw new VideoError(`HappyWan: this gateway accepts at most ${limits.files} files per request; selected ${totalMedia}`, 'too_large')
  const kindLimit = kind => !limits.signed && kind !== 'image' ? 1 : Math.min(TYPE_LIMITS[kind], limits.files)
  if (imagePaths.length > kindLimit('image')) throw new VideoError(`HappyWan: at most ${kindLimit('image')} images are allowed in this request`, 'too_large')
  if (videoPaths.length > kindLimit('video')) throw new VideoError(`HappyWan: at most ${kindLimit('video')} reference videos are allowed in this request`, 'too_large')
  if (audioPaths.length > kindLimit('audio')) throw new VideoError(`HappyWan: at most ${kindLimit('audio')} reference audio files are allowed in this request`, 'too_large')

  const ratio = input.ratio !== undefined ? input.ratio
    : mode === 'edit' ? 'adaptive'
      : input.aspect === 'portrait' ? '9:16' : '16:9'
  if (typeof ratio !== 'string' || !HAPPY_WAN_RATIOS.includes(ratio)) throw fail(`ratio must be one of ${HAPPY_WAN_RATIOS.join(', ')}`)
  if (mode === 'edit' && ratio !== 'adaptive') throw fail('video editing requires ratio adaptive')
  const resolution = input.resolution === undefined ? '720p' : typeof input.resolution === 'string' ? input.resolution.toLowerCase() : ''
  if (!HAPPY_WAN_RESOLUTIONS.includes(resolution)) throw fail('resolution must be 480p, 720p or 1080p')
  const generateAudio = boolValue(input.generateAudio, 'generateAudio', true)
  const watermark = boolValue(input.watermark, 'watermark', false)

  const media = []
  const addFiles = async (paths, kind, roleAt) => {
    for (let index = 0; index < paths.length; index++) {
      const role = typeof roleAt === 'function' ? roleAt(index) : roleAt
      const maxBytes = Math.min(TYPE_MAX_BYTES[kind], limits.fileMB * MiB)
      const raw = await readLocalFile(paths[index], kind, index, maxBytes)
      let info
      if (kind === 'image') info = imageInfo(raw.bytes)
      else if (kind === 'audio') { const mimeType = audioMimeType(raw.bytes); info = mimeType ? { mimeType } : null }
      else info = videoInfo(raw.bytes, raw.filename)
      if (!info || !TYPE_MIMES[kind].has(info.mimeType)) {
        const formats = kind === 'image' ? 'JPEG, PNG, WebP or BMP' : kind === 'video' ? 'a valid MP4 or MOV with one video track and readable duration' : 'MP3 or WAV'
        throw fail(`${kind} ${index + 1} (${raw.filename}) must be ${formats}`)
      }
      media.push({
        field: role, type: kind, role, mimeType: info.mimeType, filename: raw.filename,
        uploadFilename: `happywan-${role}-${index + 1}.${EXTENSIONS[info.mimeType]}`,
        bytes: raw.bytes, size: raw.bytes.length,
        ...(kind === 'video' ? { durationSeconds: info.durationSeconds } : {}),
        ...(kind === 'image' && info.width && info.height ? { width: info.width, height: info.height } : {}),
      })
    }
  }
  if (mode === 'start_end') await addFiles(imagePaths, 'image', index => index === 0 ? 'first_frame' : 'last_frame')
  else await addFiles(imagePaths, 'image', 'reference_image')
  await addFiles(videoPaths, 'video', 'reference_video')
  await addFiles(audioPaths, 'audio', 'reference_audio')

  if (media.length > limits.files) throw new VideoError(`HappyWan: this gateway accepts at most ${limits.files} files per request`, 'too_large')
  let requestBytes = 0
  for (const file of media) requestBytes += limits.signed ? file.size : 4 * Math.ceil(file.size / 3)
  if (requestBytes + 65536 > limits.bodyMB * MiB) {
    throw new VideoError(`HappyWan: request media exceeds the gateway limit of ${limits.bodyMB} MiB${limits.signed ? '' : ' (inline uploads are encoded as base64)'}; reduce files or size`, 'too_large')
  }
  const videoSeconds = media.filter(file => file.type === 'video').reduce((sum, file) => sum + file.durationSeconds, 0)
  const billedSeconds = duration === -1 ? (inline ? 30 : 45) : Math.max(5, duration)
  if (limits.signed && media.length > 0 && videoSeconds > 3555) throw fail('reference videos exceed the gateway preflight limit of 3555 seconds')
  if (videoSeconds + billedSeconds > 3600) throw fail('output and reference-video durations exceed 3600 seconds')
  const wireMode = mode === 'references' ? 'reference' : mode === 'edit' || mode === 'extend' ? mode : undefined
  const fields = { model: HAPPY_WAN_MODEL, prompt, ratio, resolution, duration, generate_audio: generateAudio, watermark,
    ...(wireMode ? { omni_reference_task_type: wireMode } : {}) }
  const order = []
  let position = 0
  const pushOrder = file => order.push({
    position: ++position, type: file.type, role: file.role, filename: file.filename, mimeType: file.mimeType, size: file.size,
    ...(file.field === 'first_frame' ? { label: '首帧' } : file.field === 'last_frame' ? { label: '尾帧' } : {}),
    ...(file.type === 'video' ? { durationSeconds: file.durationSeconds } : {}),
  })
  if (mode === 'start_end') media.forEach(pushOrder)
  else {
    let imageN = 0, videoN = 0, audioN = 0
    for (const file of media) {
      const label = file.type === 'image' ? `图${++imageN}` : file.type === 'video' ? `视频${++videoN}` : `音频${++audioN}`
      pushOrder(file)
      order.at(-1).label = label
    }
  }
  const videoSignature = createHash('sha256')
  for (const [index, file] of media.entries()) if (file.type === 'video') {
    videoSignature.update(String(index)).update('\0').update(file.field).update('\0').update(String(file.size)).update('\0').update(file.bytes).update('\0')
  }
  const normalized = {
    protocol: HAPPY_WAN_MODEL, model: HAPPY_WAN_MODEL, prompt, ratio, resolution, duration,
    seconds: billedSeconds, smartDuration: duration === -1, generateAudio, watermark,
    aspect: ratio === '9:16' || ratio === '3:4' ? 'portrait' : 'landscape',
    referencesCount: imagePaths.length, referenceMode: mode, referenceVideoCount: videoPaths.length,
    referenceAudioCount: audioPaths.length, referenceVideoSeconds: videoSeconds, fields, payload: fields,
    multipart: media.length > 0, uploadLimits: limits, inline,
  }
  return { normalized, media, order, signature: signatureOf(media), videoSignature: videoSignature.digest('hex') }
}

export function createHappyWanForm(fields, files, FormDataImpl = globalThis.FormData, BlobImpl = globalThis.Blob) {
  if (typeof FormDataImpl !== 'function' || typeof BlobImpl !== 'function') throw new TypeError('FormData and Blob are required')
  const form = new FormDataImpl()
  for (const [name, value] of Object.entries(fields)) form.append(name, String(value))
  for (const file of files) form.append(file.field, new BlobImpl([file.bytes], { type: file.mimeType }), file.uploadFilename ?? file.filename)
  return form
}

export function happyWanCapabilities(limits) {
  const normalized = normalizedLimits(limits)
  return {
    protocol: HAPPY_WAN_MODEL, ratios: [...HAPPY_WAN_RATIOS], resolutions: [...HAPPY_WAN_RESOLUTIONS],
    modes: ['auto', 'reference', 'edit', 'extend'],
    duration: { default: 5, minimum: 2, maximum: 45, smart: -1, minimumBilledSeconds: 5, smartReserveSeconds: normalized.signed ? 45 : 30 },
    upload: { ...normalized, maxReferenceVideos: !normalized.signed ? 1 : Math.min(TYPE_LIMITS.video, normalized.files), maxReferenceAudios: !normalized.signed ? 1 : Math.min(TYPE_LIMITS.audio, normalized.files) },
  }
}

/** Smart durations reserve 30/45 seconds and short clips bill as five; show that in the estimate. */
export function decorateHappyWanEstimate(estimate, normalized) {
  if (!estimate || normalized?.protocol !== HAPPY_WAN_MODEL) return estimate
  const notes = []
  if (normalized.duration === -1) notes.push(`智能时长按 ${normalized.seconds} 秒预扣估算，完成后按实际时长结算`)
  else if (normalized.duration < 5) notes.push('HappyWan 按最低 5 秒计费')
  if (!notes.length) return estimate
  return {
    ...estimate,
    ...(normalized.duration === -1 && typeof estimate.label === 'string' ? { label: estimate.label.replace(/^约\s*/, '预扣约 ') } : {}),
    detail: `${String(estimate.detail ?? '').replace(/。$/, '')}（${notes.join('；')}）。`,
  }
}
