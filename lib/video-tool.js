const outputSchema = {
  type: 'object', additionalProperties: false,
  properties: { content: { type: 'array', required: true, items: { type: 'object', additionalProperties: false,
    properties: { type: { type: 'string', const: 'text', required: true }, text: { type: 'string', required: true } } } } },
}
const textResult = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })

const videoParams = {
  prompt: { type: 'string', required: true, description: 'Video description, 1–4000 characters.' },
  model: { type: 'string', description: 'Current video model ID; defaults to the configured video model.' },
  seconds: { type: 'number', description: 'Requested duration; use the selected model capability profile when available. Models without a profile are passed through for upstream validation.' },
  resolution: { type: 'string', description: 'Requested resolution; checked against a local profile only for registered models, otherwise passed upstream.' },
  aspect: { type: 'string', description: 'landscape or portrait.' },
  referenceMode: { type: 'string', enum: ['none', 'start_end', 'references'], description: 'Choose a mode supported by the selected model profile; multi-image requests require explicit mode and order confirmation.' },
  referenceImagePaths: { type: 'array', items: { type: 'string', description: 'Absolute local filesystem path to a PNG, JPEG or WebP image.' }, description: 'Optional ordered local image paths. A registered model profile may impose a smaller image-count limit; models without a profile are passed upstream without a model-specific count limit. Each image must be ≤1.5 MiB and 2048 px edge; combined inputs have a 64 MiB local safety cap.' },
  referenceOrderConfirmed: { type: 'boolean', description: 'Set true only after the user confirms the displayed order of multiple images.' },
}

export function createVideoToolDefinitions(defineTool, operations) {
  if (typeof defineTool !== 'function') throw new TypeError('defineTool must be a function')
  const common = { output: { schema: outputSchema, render(_args, value) { return Array.isArray(value?.content) ? value.content : [{ type: 'text', text: String(value ?? '') }] } } }
  return [
    defineTool({ ...common, name: 'nikoapi_video_estimate', description: 'Estimate the price first; never submit unless the user explicitly confirms the quote in a later turn. For 2+ reference images, preserve the supplied array order and describe each image using its visible content, numbered in that exact order. Explain roles (start_end: image 1 is first frame, image 2 is last frame; references: ordered reference images), then ask the user to confirm the order before proceeding. Never silently reorder images.',
      parameters: videoParams, timeoutMs: 60_000,
      async execute(args) {
        if (Object.keys(args ?? {}).some(key => !Object.hasOwn(videoParams, key))) throw new TypeError('unsupported video estimate parameter')
        const result = await operations.estimate(args)
        return textResult({ ...result, instruction: result.requiresOrderConfirmation
          ? 'Show the exact numbered image order and intended frame roles; wait for the user to confirm this order.'
          : 'Report the estimate and wait for the user to confirm before submitting.' })
      } }),
    defineTool({ ...common, name: 'nikoapi_video_submit', description: 'Two-step paid operation. First call without quoteId/confirmed only returns a quote and does not submit. For multiple images, first show the numbered local image order and role to the user and wait for explicit order confirmation; then set referenceOrderConfirmed=true. Show the quote and wait for explicit cost confirmation in a later user turn. Only then call again with quoteId and confirmed=true. A matching unexpired quote including image order is required. Submission may incur charges.',
      parameters: { ...videoParams, quoteId: { type: 'string', description: 'Unexpired quoteId returned by a previous call for this exact request.' }, confirmed: { type: 'boolean', description: 'Set true only after the user explicitly confirmed the displayed estimate in a later turn.' } }, timeoutMs: 300_000,
      async execute(args, exec) {
        if (Object.keys(args ?? {}).some(key => ![...Object.keys(videoParams), 'quoteId', 'confirmed'].includes(key))) throw new TypeError('unsupported video tool parameter')
        const result = await operations.submit(args, exec)
        if (result.requiresConfirmation) return textResult({ requiresConfirmation: true, requiresOrderConfirmation: result.requiresOrderConfirmation, referenceOrderConfirmed: result.referenceOrderConfirmed,
          quoteId: result.quoteId, expiresAt: result.expiresAt, model: result.model, capabilities: result.capabilities, params: result.params, estimate: result.estimate,
          instruction: result.requiresOrderConfirmation ? 'Show the ordered image list and frame/reference roles; wait for the user to confirm that exact order before any submission.' : 'Show the estimate to the user; do not submit until they explicitly confirm in a later turn.' })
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
