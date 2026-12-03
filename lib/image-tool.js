const SAFE_ERROR_NAMES = new Set([
  'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError',
  'AggregateError', 'AbortError', 'TimeoutError',
])
const SAFE_FAILURE_STAGES = new Set(['module_import', 'definition', 'registration'])

export function imageToolFailureDiagnostic(stage, error) {
  const safeStage = SAFE_FAILURE_STAGES.has(stage) ? stage : 'unknown'
  const errorType = SAFE_ERROR_NAMES.has(error?.name) ? error.name : 'Error'
  return `nikoapi: image tool ${safeStage} failed (${errorType})`
}

export function installImageTool({ loadDefineTool, createDefinition, register, isActive = () => true, onFailure = () => {}, onRegistered = () => {} }) {
  let stopped = false
  let unregister
  const report = (stage, error) => { try { onFailure(stage, error) } catch {} }
  const dispose = () => {
    stopped = true
    try { unregister?.() } catch {}
  }
  const ready = Promise.resolve().then(loadDefineTool).then(defineTool => {
    if (stopped || !isActive()) return
    if (typeof defineTool !== 'function') {
      report('module_import', new TypeError('defineTool export unavailable'))
      return
    }
    let definition
    try { definition = createDefinition(defineTool) }
    catch (error) { report('definition', error); return }
    if (stopped || !isActive()) return
    try {
      unregister = register(definition)
      if (stopped) dispose()
      else { try { onRegistered() } catch {} }
    } catch (error) { report('registration', error) }
  }, error => {
    if (!stopped && isActive()) report('module_import', error)
  })
  return { ready, dispose }
}

const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    content: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          type: { type: 'string', const: 'text', required: true },
          text: { type: 'string', required: true },
        },
      },
    },
  },
}

export function createImageToolDefinition(defineTool, execute) {
  if (typeof defineTool !== 'function') throw new TypeError('defineTool must be a function')
  return defineTool({
    name: 'nikoapi_image',
    description: 'Generate or edit an image with the NikoAPI image key chosen in settings. Saves the result to disk and returns the file paths and the per-image price.',
    parameters: {
      prompt: { type: 'string', required: true, description: 'What to draw; for edits, describe only the requested change.' },
      model: { type: 'string', description: 'Image model id; defaults to the model chosen in settings.' },
      size: { type: 'string', description: 'Requested output size, e.g. 1024x1024, 1536x1024, 1792x1024, or 2048x1152. Other non-empty sizes are passed through to the upstream model.' },
      dir: { type: 'string', description: 'Output directory for this call; defaults to the directory in settings.' },
      referenceImage: { type: 'string', description: 'Optional path to a reference image; when present the call edits it instead of generating.' },
    },
    output: {
      schema: outputSchema,
      render(_args, value) {
        return Array.isArray(value?.content) ? value.content : [{ type: 'text', text: String(value ?? '') }]
      },
    },
    timeoutMs: 300_000,
    async execute(args, exec) {
      const allowed = new Set(['prompt', 'model', 'size', 'dir', 'referenceImage'])
      if (Object.keys(args ?? {}).some(key => !allowed.has(key))) throw new TypeError('unsupported image tool parameter')
      return execute(args, exec)
    },
  })
}
