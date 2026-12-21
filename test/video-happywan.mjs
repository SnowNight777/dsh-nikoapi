import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareHappyWanRequest, createHappyWanForm, decorateHappyWanEstimate, happyWanCapabilities, HAPPY_WAN_LEGACY_LIMITS } from '../lib/video-happywan.js'
import { makeBmp, makeJpeg, makeMp3, makeMp4, makePng, makeWav } from './video-fixtures.mjs'

const signed = { signed: true, files: 32, fileMB: 64, bodyMB: 128 }
const home = await mkdtemp(join(tmpdir(), 'nikoapi-happywan-'))
let checks = 0
const ok = condition => { assert.ok(condition); checks++ }
try {
  const first = join(home, 'first.png'), second = join(home, 'second.bmp'), jpeg = join(home, 'third.jpg')
  const clip = join(home, 'clip.mp4'), mov = join(home, 'other.mov'), audio = join(home, 'sound.wav'), mp3 = join(home, 'sound.mp3')
  const firstBytes = makePng(8, 6, 1), secondBytes = makeBmp(5, 4, 2), jpegBytes = makeJpeg()
  const clipBytes = makeMp4({ duration: 3.2 }), movBytes = makeMp4({ duration: 1.5, brand: 'qt  ' }), audioBytes = makeWav(3), mp3Bytes = makeMp3(4)
  await Promise.all([
    writeFile(first, firstBytes), writeFile(second, secondBytes), writeFile(jpeg, jpegBytes),
    writeFile(clip, clipBytes), writeFile(mov, movBytes), writeFile(audio, audioBytes), writeFile(mp3, mp3Bytes),
  ])

  // Text-only defaults and smart-duration pre-deduction.
  const text = await prepareHappyWanRequest({ prompt: '  a cat  ', seconds: -1 }, { limits: signed })
  assert.deepEqual(text.normalized.fields, {
    model: 'happywan', prompt: 'a cat', ratio: '16:9', resolution: '720p', duration: -1,
    generate_audio: true, watermark: false,
  })
  ok(text.normalized.seconds === 45 && text.normalized.duration === -1 && !text.normalized.multipart)
  const smartEstimate = decorateHappyWanEstimate({ known: true, label: '约 ¥5.40', detail: '预计总费用 ¥5.40。' }, text.normalized)
  ok(smartEstimate.label === '预扣约 ¥5.40')
  ok(/按 45 秒预扣/.test(smartEstimate.detail) && /完成后按实际时长结算/.test(smartEstimate.detail))
  ok(happyWanCapabilities(signed).duration.smartReserveSeconds === 45)
  ok(happyWanCapabilities(HAPPY_WAN_LEGACY_LIMITS).duration.smartReserveSeconds === 30)

  // Frames keep first/last roles, exact original bytes and bill at least five seconds.
  const frames = await prepareHappyWanRequest({ prompt: 'frames', referenceMode: 'start_end', referenceImagePaths: [first, second], seconds: 4 }, { limits: signed })
  assert.deepEqual(frames.media.map(file => file.field), ['first_frame', 'last_frame'])
  assert.deepEqual(frames.media.map(file => file.type), ['image', 'image'])
  assert.deepEqual(frames.order.map(row => row.label), ['首帧', '尾帧'])
  ok(frames.media[0].bytes.equals(firstBytes) && frames.media[1].bytes.equals(secondBytes))
  ok(frames.normalized.seconds === 5 && frames.normalized.duration === 4 && frames.normalized.multipart)
  ok(frames.normalized.fields.omni_reference_task_type === undefined)
  const shortEstimate = decorateHappyWanEstimate({ known: true, label: '约 ¥0.60', detail: '预计总费用 ¥0.60。' }, frames.normalized)
  ok(shortEstimate.label === '约 ¥0.60' && /最低 5 秒计费/.test(shortEstimate.detail))
  const reversedFrames = await prepareHappyWanRequest({ prompt: 'frames', referenceMode: 'start_end', referenceImagePaths: [second, first], seconds: 4 }, { limits: signed })
  ok(frames.signature !== reversedFrames.signature)
  const oneFrame = await prepareHappyWanRequest({ prompt: 'one', referenceImagePaths: [first] }, { limits: signed })
  ok(oneFrame.normalized.referenceMode === 'start_end' && oneFrame.media[0].field === 'first_frame' && oneFrame.normalized.seconds === 5)

  // Mixed references map to the real multipart field names and preserve type-local order labels.
  const mixed = await prepareHappyWanRequest({
    prompt: '  combine  ', referenceMode: 'references', referenceImagePaths: [first, jpeg], referenceVideos: [clip],
    referenceAudioPaths: [audio, mp3], seconds: 6, ratio: '21:9', resolution: '1080P', generateAudio: false, watermark: true,
  }, { limits: signed })
  assert.deepEqual(mixed.normalized.fields, {
    model: 'happywan', prompt: 'combine', ratio: '21:9', resolution: '1080p', duration: 6,
    generate_audio: false, watermark: true, omni_reference_task_type: 'reference',
  })
  assert.deepEqual(mixed.media.map(file => file.field), ['reference_image', 'reference_image', 'reference_video', 'reference_audio', 'reference_audio'])
  assert.deepEqual(mixed.order.map(row => row.label), ['图1', '图2', '视频1', '音频1', '音频2'])
  assert.equal(mixed.normalized.referenceVideoSeconds, 3.2)
  ok(mixed.media[0].bytes.equals(firstBytes) && mixed.media[1].bytes.equals(jpegBytes) && mixed.media[2].bytes.equals(clipBytes))
  ok(mixed.media[0].uploadFilename === 'happywan-reference_image-1.png')
  ok(mixed.media[2].uploadFilename === 'happywan-reference_video-1.mp4')
  const form = createHappyWanForm(mixed.normalized.fields, mixed.media)
  assert.deepEqual([...form.keys()], ['model', 'prompt', 'ratio', 'resolution', 'duration', 'generate_audio', 'watermark', 'omni_reference_task_type', 'reference_image', 'reference_image', 'reference_video', 'reference_audio', 'reference_audio'])
  ok(form.get('model') === 'happywan' && form.get('duration') === '6' && form.get('generate_audio') === 'false' && form.get('omni_reference_task_type') === 'reference')
  ok(form.get('reference_videos') === null && form.get('reference_audios') === null)
  const images = form.getAll('reference_image')
  ok(images.length === 2 && images[0].name === 'happywan-reference_image-1.png' && images[0].type === 'image/png')
  ok(Buffer.from(await images[0].arrayBuffer()).equals(firstBytes))
  const videoPart = form.get('reference_video')
  ok(videoPart.type === 'video/mp4' && Buffer.from(await videoPart.arrayBuffer()).equals(clipBytes))
  const audioParts = form.getAll('reference_audio')
  ok(audioParts.length === 2 && audioParts[0].type === 'audio/wav' && audioParts[1].type === 'audio/mpeg')
  await writeFile(first, makePng(8, 6, 8))
  const changedBytes = await prepareHappyWanRequest({
    prompt: 'combine', referenceMode: 'references', referenceImagePaths: [first, jpeg], referenceVideos: [clip],
    referenceAudioPaths: [audio, mp3], seconds: 6, ratio: '21:9', resolution: '1080P', generateAudio: false, watermark: true,
  }, { limits: signed })
  ok(changedBytes.signature !== mixed.signature, 'media content bytes are part of the quote signature')
  await writeFile(first, firstBytes)

  // Signed gateways allow multiple videos; the legacy inline fallback keeps the client's one-video/count/duration guard.
  const twoVideos = await prepareHappyWanRequest({ prompt: 'two', referenceVideos: [clip, mov], seconds: 5 }, { limits: signed })
  assert.deepEqual(twoVideos.normalized.fields.omni_reference_task_type, 'reference')
  ok(twoVideos.normalized.referenceVideoSeconds === 4.7 && twoVideos.media.length === 2)
  await assert.rejects(prepareHappyWanRequest({ prompt: 'two', referenceVideos: [clip, mov], seconds: 5 }, { limits: HAPPY_WAN_LEGACY_LIMITS }), error => error.code === 'too_large')
  await assert.rejects(prepareHappyWanRequest({ prompt: 'long', referenceImagePaths: [first], seconds: 31 }, { limits: HAPPY_WAN_LEGACY_LIMITS }), /at most 30 seconds/)
  const smartLegacy = await prepareHappyWanRequest({ prompt: 'legacy smart', referenceImagePaths: [first], seconds: -1 }, { limits: HAPPY_WAN_LEGACY_LIMITS })
  ok(smartLegacy.normalized.seconds === 30 && smartLegacy.normalized.inline)
  const smartLegacyText = await prepareHappyWanRequest({ prompt: 'legacy text', seconds: -1 }, { limits: HAPPY_WAN_LEGACY_LIMITS })
  ok(smartLegacyText.normalized.seconds === 45 && !smartLegacyText.normalized.inline)
  await assert.rejects(prepareHappyWanRequest({ prompt: 'many', referenceMode: 'references', referenceImagePaths: Array(6).fill(first) }, { limits: HAPPY_WAN_LEGACY_LIMITS }), error => error.code === 'too_large')

  // Edit and extend use one source video; edit defaults/fixes adaptive ratio and smart duration.
  const edit = await prepareHappyWanRequest({ prompt: 'edit it', referenceMode: 'edit', referenceVideos: [clip] }, { limits: signed })
  ok(edit.normalized.fields.ratio === 'adaptive' && edit.normalized.fields.duration === -1 && edit.normalized.fields.omni_reference_task_type === 'edit')
  ok(edit.normalized.seconds === 45 && edit.media[0].role === 'reference_video')
  await assert.rejects(prepareHappyWanRequest({ prompt: 'edit it', referenceMode: 'edit', referenceVideos: [clip], ratio: '16:9' }, { limits: signed }), /ratio adaptive/)
  await assert.rejects(prepareHappyWanRequest({ prompt: 'edit it', referenceMode: 'edit', referenceVideos: [clip], seconds: 5 }, { limits: signed }), /duration -1/)
  await assert.rejects(prepareHappyWanRequest({ prompt: 'edit it', referenceMode: 'edit', referenceImagePaths: [first] }, { limits: signed }), /exactly one source video/)
  await assert.rejects(prepareHappyWanRequest({ prompt: 'edit it', referenceMode: 'edit', referenceVideos: [clip, mov] }, { limits: signed }), /exactly one source video/)
  const extend = await prepareHappyWanRequest({ prompt: 'continue', referenceMode: 'extend', referenceVideos: [clip], referenceImagePaths: [first, jpeg], referenceAudioPaths: [mp3], seconds: 10, ratio: '9:16' }, { limits: signed })
  ok(extend.normalized.fields.omni_reference_task_type === 'extend' && extend.normalized.fields.ratio === '9:16' && extend.normalized.fields.duration === 10)
  assert.deepEqual(extend.media.map(file => file.field), ['reference_image', 'reference_image', 'reference_video', 'reference_audio'])
  assert.deepEqual(extend.order.map(row => row.label), ['图1', '图2', '视频1', '音频1'])
  ok(extend.normalized.seconds === 10)

  // HappyWan-specific validation and gateway limits fail closed before any network submission.
  const rejectInput = (input, pattern, limits = signed) => assert.rejects(
    prepareHappyWanRequest({ prompt: 'check', ...input }, { limits }),
    error => pattern instanceof RegExp ? pattern.test(error.message) : error.code === pattern,
  )
  await assert.rejects(prepareHappyWanRequest({ prompt: '   ' }, { limits: signed }), /prompt must contain/)
  await rejectInput({ referenceMode: 'references', referenceVideos: ['https://example.com/clip.mp4'] }, /absolute local file path|was not found/)
  await rejectInput({ referenceMode: 'references', referenceVideos: [join(home, 'missing.mp4')] }, /was not found/)
  await rejectInput({ referenceMode: 'references', referenceImagePaths: [home] }, /regular file/)
  await rejectInput({ referenceVideoSeconds: 3, referenceMode: 'references', referenceVideos: [clip] }, /not allowed/)
  await rejectInput({ seconds: 1 }, /seconds must be -1/)
  await rejectInput({ seconds: 46 }, /seconds must be -1/)
  await rejectInput({ duration: 5, seconds: 6 }, /conflicting video durations/)
  await rejectInput({ resolution: '4k' }, /resolution must be/)
  await rejectInput({ ratio: '1:2' }, /ratio must be one of/)
  await rejectInput({ generateAudio: 'true' }, /generateAudio must be a boolean/)
  await rejectInput({ watermark: 1 }, /watermark must be a boolean/)
  await rejectInput({ referenceMode: 'auto' }, /referenceMode is invalid/)
  await rejectInput({ referenceMode: 'none', referenceImagePaths: [first] }, /cannot be combined with media/)
  await rejectInput({ referenceMode: 'references' }, /at least one image, video or audio/)
  await rejectInput({ referenceMode: 'references', referenceImagePaths: [first], referenceVideos: ['https://example.com/clip.mp4'] }, /absolute local file path/)
  await rejectInput({ referenceMode: 'start_end', referenceImagePaths: [first, second], referenceVideos: [clip] }, /cannot be combined/)
  await rejectInput({ referenceMode: 'start_end', referenceImagePaths: [first, second, jpeg] }, /one or two ordered images/)
  await rejectInput({ referenceMode: 'references', referenceVideos: [audio] }, /valid MP4 or MOV/)
  await rejectInput({ referenceMode: 'references', referenceImagePaths: [audio] }, /JPEG, PNG, WebP or BMP/)
  await rejectInput({ referenceMode: 'references', referenceAudioPaths: [first] }, /MP3 or WAV/)
  const audioOnlyClip = join(home, 'audio-only.mp4')
  await writeFile(audioOnlyClip, makeMp4({ videoTrack: false }))
  await rejectInput({ referenceMode: 'references', referenceVideos: [audioOnlyClip] }, /valid MP4 or MOV/)
  const clipAsBin = join(home, 'batch-output.bin')
  await writeFile(clipAsBin, clipBytes)
  const sniffedVideo = await prepareHappyWanRequest({ prompt: 'content sniff', referenceVideos: [clipAsBin] }, { limits: signed })
  ok(sniffedVideo.media[0].mimeType === 'video/mp4' && sniffedVideo.media[0].bytes.equals(clipBytes))
  const longClip = join(home, 'long.mp4')
  await writeFile(longClip, makeMp4({ duration: 3556 }))
  await rejectInput({ referenceMode: 'references', referenceVideos: [longClip] }, /preflight limit of 3555 seconds/)
  await rejectInput({ referenceMode: 'references', referenceImagePaths: [first, jpeg, second] }, 'too_large', { ...signed, files: 2 })
  const bigBmp = Buffer.concat([makeBmp(3, 2), Buffer.alloc(1_048_600)])
  const bigPath = join(home, 'large.bmp')
  await writeFile(bigPath, bigBmp)
  await rejectInput({ referenceMode: 'references', referenceImagePaths: [bigPath] }, 'too_large', { ...signed, fileMB: 1, bodyMB: 128 })
  const nearBody = Buffer.concat([makeBmp(3, 2), Buffer.alloc(800_000)])
  const nearPath = join(home, 'body-limit.bmp')
  await writeFile(nearPath, nearBody)
  await rejectInput({ referenceMode: 'references', referenceImagePaths: [nearPath] }, 'too_large', { ...HAPPY_WAN_LEGACY_LIMITS, bodyMB: 1 })
} finally { await rm(home, { recursive: true, force: true }) }
console.log(`happywan media/protocol: ${checks} highlighted checks passed`)
