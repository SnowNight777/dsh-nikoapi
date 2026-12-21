const range = (from, to) => Object.freeze(Array.from({ length: to - from + 1 }, (_, index) => from + index))
export const MAX_REFERENCE_IMAGES = 30
const makeProfile = ({ resolutions, maxReferenceImages, maxReferenceVideos = 0, maxReferenceVideoSeconds = 30,
  maxReferenceVideoTotalSeconds = 30, textSeconds, startSeconds, startEndSeconds, referenceSeconds }) => Object.freeze({
  resolutions: Object.freeze(resolutions),
  maxReferenceImages,
  maxReferenceVideos,
  maxReferenceVideoSeconds,
  maxReferenceVideoTotalSeconds,
  durations: Object.freeze({
    text: Object.freeze(textSeconds),
    start: Object.freeze(startSeconds),
    startEnd: Object.freeze(startEndSeconds),
    references: Object.freeze(referenceSeconds),
  }),
})

const veo = makeProfile({ resolutions: ['720p', '1080p', '4k'], maxReferenceImages: 3,
  textSeconds: [4, 6, 8], startSeconds: [4, 6, 8], startEndSeconds: [4, 6], referenceSeconds: [8] })

// Veo profile follows the supplied local video-client sample. Seedance docs:
// https://docs.volcengine.com/docs/ark/seedance-2-5?lang=zh and
// https://docs.volcengine.com/docs/ark/create-video-generation-task-api; Kling docs:
// https://app.klingai.com/global/dev/document-api/quickStart/productIntroduction/overview.
// Provider capabilities are not a guarantee that every NikoAPI relay enables them.
const seedance25 = makeProfile({ resolutions: ['480p', '720p', '1080p'], maxReferenceImages: 30,
  maxReferenceVideos: 10, maxReferenceVideoSeconds: 30, maxReferenceVideoTotalSeconds: 30,
  textSeconds: range(4, 30), startSeconds: range(4, 30), startEndSeconds: range(4, 30), referenceSeconds: range(4, 30) })
const seedance25Flash = makeProfile({ resolutions: ['480p', '720p', '1080p'], maxReferenceImages: 10,
  maxReferenceVideos: 5, maxReferenceVideoSeconds: 30, maxReferenceVideoTotalSeconds: 30,
  textSeconds: range(4, 30), startSeconds: range(4, 30), startEndSeconds: range(4, 30), referenceSeconds: range(4, 30) })
const kling4 = makeProfile({ resolutions: ['720p', '1080p', '4k'], maxReferenceImages: 10,
  textSeconds: range(3, 30), startSeconds: range(3, 30), startEndSeconds: range(3, 30), referenceSeconds: range(3, 30) })

const profiles = new Map([
  ['veo-3.1-fast', veo],
  ['veo-3.1-lite', veo],
  ['veo-3.1-quality', veo],
  ['seedance-2.5', seedance25],
  ['seedance-2.5-flash', seedance25Flash],
  ['kling-v4.0', kling4],
])

export function videoCapabilities(model) {
  return profiles.get(model) ?? null
}

export function maxVideoReferenceImages() {
  return MAX_REFERENCE_IMAGES
}
