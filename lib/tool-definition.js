function isRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) }

function compileSchema(spec, path) {
  if (!isRecord(spec)) throw new TypeError(`${path} must be a schema object`)
  const schema = {}
  for (const key of ['title', 'description', 'default', 'examples', 'const', 'enum', 'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'format']) {
    if (Object.hasOwn(spec, key)) schema[key] = spec[key]
  }
  if (spec.type === 'object') {
    schema.type = 'object'
    schema.additionalProperties = spec.additionalProperties === true
    const properties = {}
    const required = []
    for (const [name, property] of Object.entries(spec.properties ?? {})) {
      if (!isRecord(property)) throw new TypeError(`${path}.properties.${name} must be a schema object`)
      if (property.required === true) required.push(name)
      const nested = { ...property }
      delete nested.required
      properties[name] = compileSchema(nested, `${path}.properties.${name}`)
    }
    schema.properties = properties
    if (required.length) schema.required = required
  } else if (spec.type === 'array') {
    schema.type = 'array'
    if (spec.items) schema.items = compileSchema(spec.items, `${path}.items`)
  } else if (['string', 'number', 'integer', 'boolean'].includes(spec.type)) {
    schema.type = spec.type
  } else {
    throw new TypeError(`${path}.type is unsupported`)
  }
  return schema
}

function validate(schema, value, path, errors) {
  if (schema.type === 'object') {
    if (!isRecord(value)) { errors.push(`${path} must be an object`); return }
    for (const name of schema.required ?? []) if (!Object.hasOwn(value, name)) errors.push(`${path}.${name} is required`)
    for (const [name, child] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties ?? {}, name)) {
        if (!schema.additionalProperties) errors.push(`${path}.${name} is not supported`)
      } else validate(schema.properties[name], child, `${path}.${name}`, errors)
    }
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) { errors.push(`${path} must be an array`); return }
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} must contain at least ${schema.minItems} items`)
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} must contain at most ${schema.maxItems} items`)
    if (schema.items) value.forEach((entry, index) => validate(schema.items, entry, `${path}[${index}]`, errors))
  } else if (schema.type === 'string') {
    if (typeof value !== 'string') errors.push(`${path} must be a string`)
  } else if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || schema.type === 'integer' && !Number.isInteger(value)) errors.push(`${path} must be a ${schema.type}`)
  } else if (schema.type === 'boolean' && typeof value !== 'boolean') errors.push(`${path} must be a boolean`)
  if (errors.length && errors.at(-1)?.startsWith(`${path} `)) return
  if (Object.hasOwn(schema, 'const') && value !== schema.const) errors.push(`${path} must equal ${JSON.stringify(schema.const)}`)
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} must be one of the allowed values`)
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path} is too short`)
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path} is too long`)
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} has an invalid format`)
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} is below the minimum`)
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} is above the maximum`)
  }
}

/** Build a registry-ready tool definition without requiring a runtime peer import. */
export function defineTool(options) {
  if (!isRecord(options) || typeof options.name !== 'string' || typeof options.execute !== 'function' || typeof options.output?.render !== 'function') {
    throw new TypeError('tool definition requires name, execute, and output.render')
  }
  const parameters = compileSchema({ type: 'object', additionalProperties: false, properties: options.parameters ?? {} }, `${options.name}.parameters`)
  const outputSchema = compileSchema(options.output.schema, `${options.name}.output`)
  const execute = options.execute
  return {
    ...options,
    parameters,
    output: { ...options.output, schema: outputSchema },
    async execute(args, exec) {
      const errors = []
      validate(parameters, args, 'args', errors)
      if (errors.length) throw new TypeError(`${options.name}: ${errors.join('; ')}`)
      return execute(args, exec)
    },
  }
}
