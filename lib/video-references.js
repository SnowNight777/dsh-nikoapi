import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { VideoError, MAX_REFERENCE_BYTES } from './video-client.js'

export const MAX_REFERENCE_TOTAL_BYTES = 64 * 1024 * 1024

function imageInfo(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { mime: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 4 < bytes.length) {
      if (bytes[offset++] !== 0xff) continue
      let marker = bytes[offset++]
      while (marker === 0xff && offset < bytes.length) marker = bytes[offset++]
      if ([0xd8, 0xd9, 0x01].includes(marker) || marker >= 0xd0 && marker <= 0xd7) continue
      if (offset + 2 > bytes.length) break
      const length = bytes.readUInt16BE(offset)
      if (length < 2 || offset + length > bytes.length) break
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 7) break
        return { mime: 'image/jpeg', height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) }
      }
      offset += length
    }
    throw new VideoError('reference JPEG has no supported size header', 'bad_input')
  }
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = bytes.toString('ascii', 12, 16)
    if (chunk === 'VP8X') return { mime: 'image/webp', width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) }
    if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      const b1 = bytes[21], b2 = bytes[22], b3 = bytes[23], b4 = bytes[24]
      return { mime: 'image/webp', width: 1 + (((b2 & 0x3f) << 8) | b1), height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)) }
    }
    throw new VideoError('reference WebP encoding is unsupported', 'bad_input')
  }
  throw new VideoError('reference must be a PNG, JPEG or WebP image', 'bad_input')
}

/** Reads ordered local image files from explicit absolute paths with bounded allocation. */
export async function loadImageReferences(paths) {
  if (paths === undefined) return { dataUrls: [], signature: '', order: [] }
  if (!Array.isArray(paths) || paths.length < 1 || paths.some(path => typeof path !== 'string' || !path.trim() || path.length > 4096)) {
    throw new VideoError('provide one or more ordered local image file paths', 'bad_input')
  }
  const dataUrls = [], order = [], hash = createHash('sha256')
  let totalBytes = 0
  for (let index = 0; index < paths.length; index++) {
    if (!isAbsolute(paths[index].trim())) throw new VideoError('reference path must be an absolute local file path', 'bad_input')
    const requested = resolve(paths[index].trim())
    const file = await realpath(requested).catch(() => null)
    if (!file) throw new VideoError(`reference image ${index + 1} was not found`, 'bad_input')
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) throw new VideoError(`reference image ${index + 1} must be a regular file`, 'bad_input')
    const handle = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)).catch(() => null)
    if (!handle) throw new VideoError(`reference image ${index + 1} could not be opened`, 'bad_input')
    let bytes
    try {
      const meta = await handle.stat()
      if (!meta.isFile() || meta.size < 1 || meta.size > MAX_REFERENCE_BYTES) throw new VideoError(`reference image ${index + 1} must be a file no larger than 1.5 MiB`, 'too_large')
      totalBytes += meta.size
      if (totalBytes > MAX_REFERENCE_TOTAL_BYTES) throw new VideoError('combined reference images exceed the plugin safety limit of 64 MiB', 'too_large')
      bytes = Buffer.alloc(meta.size)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) throw new VideoError(`reference image ${index + 1} changed while being read`, 'bad_input')
        offset += bytesRead
      }
    } catch (error) {
      if (error instanceof VideoError) throw error
      throw new VideoError(`reference image ${index + 1} could not be read`, 'bad_input')
    } finally { await handle.close().catch(() => {}) }
    const image = imageInfo(bytes)
    if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width < 1 || image.height < 1 || Math.max(image.width, image.height) > 2048) {
      throw new VideoError(`reference image ${index + 1} must have a longest edge no larger than 2048 pixels`, 'too_large')
    }
    dataUrls.push(`data:${image.mime};base64,${bytes.toString('base64')}`)
    hash.update(String(index)).update('\0').update(bytes).update('\0')
    order.push({ position: index + 1, filename: basename(file), width: image.width, height: image.height })
  }
  return { dataUrls, signature: hash.digest('hex'), order }
}
