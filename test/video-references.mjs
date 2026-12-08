import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadImageReferences } from '../lib/video-references.js'

const png = (width, height, extra = Buffer.alloc(0)) => {
  const bytes = Buffer.alloc(24 + extra.length)
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes, 0)
  bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20); extra.copy(bytes, 24)
  return bytes
}
const home = await mkdtemp(join(tmpdir(), 'nikoapi-reference-'))
try {
  const objects = join(home, 'attachments', 'v1', 'objects', 'aa')
  await mkdir(objects, { recursive: true })
  const first = join(objects, 'first.png'), second = join(objects, 'second.png')
  await writeFile(first, png(10, 12)); await writeFile(second, png(14, 16))
  const loaded = await loadImageReferences([first, second])
  assert.deepEqual(loaded.order.map(row => row.position), [1, 2])
  assert.deepEqual(loaded.order.map(row => row.filename), ['first.png', 'second.png'])
  assert.match(loaded.dataUrls[0], /^data:image\/png;base64,/)
  const reversed = await loadImageReferences([second, first])
  assert.notEqual(reversed.signature, loaded.signature, 'order is part of the quote signature')
  const generatedDir = join(home, 'ai-generated-output')
  await mkdir(generatedDir)
  const generated = join(generatedDir, 'batch-image-01.bin')
  await writeFile(generated, png(18, 20))
  const arbitraryPath = await loadImageReferences([generated])
  assert.deepEqual(arbitraryPath.order.map(row => row.filename), ['batch-image-01.bin'], 'accepts a valid image from any absolute local path, regardless of extension')
  assert.match(arbitraryPath.dataUrls[0], /^data:image\/png;base64,/)
  const manyUnknownModelRefs = await loadImageReferences(Array(31).fill(generated))
  assert.equal(manyUnknownModelRefs.order.length, 31, 'does not impose the known-model count limit while reading paths')
  await assert.rejects(loadImageReferences(['relative.png']), /absolute local file path/)
  await assert.rejects(loadImageReferences([generatedDir]), /regular file/)
  await assert.rejects(loadImageReferences([join(home, 'missing.png')]), /not found/)
  const oversized = join(generatedDir, 'too-wide.png'); await writeFile(oversized, png(2049, 1))
  await assert.rejects(loadImageReferences([oversized]), /2048 pixels/)
  const huge = join(generatedDir, 'too-large.png'); await writeFile(huge, png(1, 1, Buffer.alloc(1_572_865)))
  await assert.rejects(loadImageReferences([huge]), /1.5 MiB/)
  console.log('video local image path validation/order checks passed')
} finally { await rm(home, { recursive: true, force: true }) }
