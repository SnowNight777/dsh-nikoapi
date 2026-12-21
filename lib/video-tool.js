const outputSchema = {
  type: 'object', additionalProperties: false,
  properties: { content: { type: 'array', required: true, items: { type: 'object', additionalProperties: false,
    properties: { type: { type: 'string', const: 'text', required: true }, text: { type: 'string', required: true } } } } },
}
const textResult = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })

const videoParams = {
  prompt: { type: 'string', required: true, description: 'Video description, 1–4000 characters.' },
  model: { type: 'string', description: 'Current video model ID; defaults to the configured video model.' },
  seconds: { type: 'number', description: 'Requested output duration. HappyWan accepts an integer from 2 to 45, or -1 for smart duration; it bills at least 5 seconds and reserves 45 seconds for smart duration (30 on the legacy inline path). Other models use their capability profile or upstream validation.' },
  resolution: { type: 'string', description: 'Requested resolution; checked against a local profile only for registered models, otherwise passed upstream.' },
  ratio: { type: 'string', enum: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], description: 'HappyWan only: output aspect ratio, default 16:9. In edit mode it must be adaptive (the default in that mode). Other models use aspect.' },
  aspect: { type: 'string', description: 'landscape or portrait.' },
  referenceMode: { type: 'string', enum: ['none', 'start_end', 'references', 'edit', 'extend'], description: 'none: no media; start_end: ordered first/last-frame images; references: ordered reference images/videos/audio (HappyWan omni reference); edit/extend: HappyWan video editing/extension, requires exactly one source video in referenceVideos and allows extra reference media. edit requires ratio adaptive and seconds -1.' },
  referenceImagePaths: { type: 'array', items: { type: 'string', description: 'Absolute local image file path.' }, description: 'Optional ordered local image paths. HappyWan uploads original JPG/PNG/WebP/BMP files unchanged; start_end uses first_frame/last_frame, other reference modes use reference_image. Other models keep the existing PNG/JPEG/WebP ≤1.5 MiB and 2048 px processed path; models without a registered profile are passed upstream without a model-specific count limit.' },
  referenceVideos: { type: 'array', items: { type: 'string', description: 'Absolute local MP4/MOV path; non-HappyWan paths may also use a public HTTPS URL.' }, description: 'Optional ordered reference videos. HappyWan requires original local MP4/MOV files; they are uploaded as multipart reference_video and public URLs are not accepted. The gateway derives reference-video seconds from metadata for billing.' },
  referenceAudioPaths: { type: 'array', items: { type: 'string', description: 'Absolute local MP3 or WAV audio file path.' }, description: 'HappyWan only: optional ordered local MP3/WAV files uploaded as multipart reference_audio; duration is not billed by input_seconds.' },
  referenceVideoSeconds: { type: 'number', description: 'Non-HappyWan only: optional combined duration for HTTPS reference-video URLs whose duration is unknown. HappyWan rejects this and reads every local reference video duration from its MP4/MOV metadata.' },
  generateAudio: { type: 'boolean', description: 'HappyWan only: generate audio (wire generate_audio), default true.' },
  watermark: { type: 'boolean', description: 'HappyWan only: output watermark (wire watermark), default false.' },
  referenceOrderConfirmed: { type: 'boolean', description: 'Set true only after the user confirms the displayed numbered image/video/audio reference order and roles.' },
}

export function createVideoToolDefinitions(defineTool, operations) {
  if (typeof defineTool !== 'function') throw new TypeError('defineTool must be a function')
  const common = { output: { schema: outputSchema, render(_args, value) { return Array.isArray(value?.content) ? value.content : [{ type: 'text', text: String(value ?? '') }] } } }
  return [
    defineTool({ ...common, name: 'nikoapi_video_estimate', description: 'Estimate the price first; never submit unless the user explicitly confirms the quote in a later turn. HappyWan uses referenceMode none/start_end/references/edit/extend; its local images, videos and audio are uploaded unchanged to the NikoAPI multipart endpoint, and edit/extend need exactly one source video. Preserve each supplied array order: images first, then videos, then audio. For 2+ media show the numbered filenames, type-local labels (first/last frame or 图1/视频1/音频1) and roles, then ask the user to confirm that order. Do not invent visual descriptions for local videos. Never silently reorder or drop references. Show smart-duration quotes as a reserve/pre-deduction estimate.',
      parameters: videoParams, timeoutMs: 60_000,
      async execute(args) {
        if (Object.keys(args ?? {}).some(key => !Object.hasOwn(videoParams, key))) throw new TypeError('unsupported video estimate parameter')
        const result = await operations.estimate(args)
        return textResult({ ...result, instruction: result.requiresOrderConfirmation
          ? 'Show the exact numbered media labels, filenames and roles; wait for the user to confirm this order.'
          : 'Report the estimate and wait for the user to confirm before submitting.' })
      } }),
    defineTool({ ...common, name: 'nikoapi_video_submit', description: 'Two-step paid operation. First call without quoteId/confirmed only returns a quote and does not submit. For 2+ combined references, show the ordered media list, labels and roles (HappyWan mode and multipart media included), wait for explicit order confirmation, then set referenceOrderConfirmed=true. Show the quote and wait for explicit cost confirmation in a later user turn. Only then call again with quoteId and confirmed=true. A matching unexpired quote including request parameters, media order and file contents is required. Submission may incur charges.',
      parameters: { ...videoParams, quoteId: { type: 'string', description: 'Unexpired quoteId returned by a previous call for this exact request.' }, confirmed: { type: 'boolean', description: 'Set true only after the user explicitly confirmed the displayed estimate in a later turn.' } }, timeoutMs: 300_000,
      async execute(args, exec) {
        if (Object.keys(args ?? {}).some(key => ![...Object.keys(videoParams), 'quoteId', 'confirmed'].includes(key))) throw new TypeError('unsupported video tool parameter')
        const result = await operations.submit(args, exec)
        if (result.requiresConfirmation) return textResult({ requiresConfirmation: true, requiresOrderConfirmation: result.requiresOrderConfirmation, referenceOrderConfirmed: result.referenceOrderConfirmed,
          quoteId: result.quoteId, expiresAt: result.expiresAt, model: result.model, capabilities: result.capabilities, params: result.params, estimate: result.estimate,
          instruction: result.requiresOrderConfirmation ? 'Show the ordered image/video/audio list, labels and roles; wait for the user to confirm that exact order before any submission.' : 'Show the estimate to the user; do not submit until they explicitly confirm in a later turn.' })
        return textResult({ task: result.task, estimatedCost: result.estimate, note: 'Task monitoring and download continue automatically.' })
      } }),
    defineTool({ ...common, name: 'nikoapi_video_status', description: 'Refresh status and progress for a saved NikoAPI video task. It never submits another generation. Reports elapsed generation time and estimated/actual charges when available.',
      parameters: { id: { type: 'string', required: true, description: 'Local task ID returned by nikoapi_video_submit or shown in settings.' } }, timeoutMs: 45_000,
      async execute(args) { if (Object.keys(args ?? {}).some(key => key !== 'id')) throw new TypeError('unsupported video tool parameter'); return textResult(await operations.status(args)) } }),
    defineTool({ ...common, name: 'nikoapi_video_result', description: 'Download (or return the automatically downloaded) completed video in the configured 视频/ folder. Reports elapsed generation time, pre-generation estimate, and upstream actual charge only when supplied. Never submits another generation.',
      parameters: { id: { type: 'string', required: true, description: 'Local task ID.' } }, timeoutMs: 300_000,
      async execute(args, exec) { if (Object.keys(args ?? {}).some(key => key !== 'id')) throw new TypeError('unsupported video tool parameter'); return textResult(await operations.download(args, exec)) } }),
  ]
}

export function installVideoTools({ loadDefineTool, createDefinitions, register, isActive = () => true, onFailure = () => {}, onRegistered = () => {} }) {
  let stopped = false, unregister = []
  const dispose = () => { stopped = true; for (const remove of unregister) { try { remove?.() } catch {} } unregister = [] }
  const report = error => { try { onFailure(error) } catch {} }
  const ready = Promise.resolve().then(loadDefineTool).then(defineTool => {
    if (stopped || !isActive()) return
    try {
      const definitions = createDefinitions(defineTool)
      if (!Array.isArray(definitions) || definitions.length !== 4) throw new TypeError('four video tool definitions are required')
      for (const definition of definitions) {
        if (stopped || !isActive()) break
        unregister.push(register(definition))
      }
      if (stopped) dispose(); else onRegistered()
    } catch (error) { dispose(); report(error) }
  }, report)
  return { ready, dispose }
}
